import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { isSupportedServerRequest, normalizeServerRequestResponse } from '../shared/approvals'
import {
  DEFAULT_CLIENT_INFO,
  type CodexNotification,
  type CodexStatus,
  type RpcId,
  type ServerRequest
} from '../shared/protocol'
import { JsonlDecoder } from './jsonl'

type JsonRpcId = string | number

interface RpcResponse {
  jsonrpc?: string
  id: JsonRpcId
  result?: unknown
  error?: { code?: number; message?: string; data?: unknown }
}

interface PendingRpc {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
  method: string
}

interface PendingServerRequest {
  id: RpcId
  method: string
  params: Record<string, unknown>
}

export class CodexRpcError extends Error {
  constructor(
    message: string,
    readonly code = -32000,
    readonly data?: unknown
  ) {
    super(message)
    this.name = 'CodexRpcError'
  }
}

export interface CodexClientHandlers {
  onNotification?: (notification: CodexNotification) => void
  onServerRequest?: (request: ServerRequest) => void
  onServerRequestResolved?: (requestId: RpcId) => void
  onServerRequestsCleared?: () => void
  onStatus?: (status: CodexStatus) => void
  onExit?: (detail: { code: number | null; signal: NodeJS.Signals | null; error?: string }) => void
}

export interface CodexClientOptions {
  binaryPath: string
  version?: string
  cwd?: string
  env?: NodeJS.ProcessEnv
  extraArgs?: string[]
  requestTimeoutMs?: number
  handlers?: CodexClientHandlers
  startupTimeoutMs?: number
}

const MAX_MESSAGE_BYTES = 8 * 1024 * 1024
const STDERR_TAIL_LIMIT = 4096

function idKey(id: RpcId): string {
  return typeof id === 'string' ? `s:${id}` : `n:${String(id)}`
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function sanitizeDiagnostic(text: string, maxLength = 360): string {
  const redacted = text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization)\s*[:=]\s*)[^\s"']+/gi, '$1[redacted]')
  const normalized = redacted.replace(/\s+/g, ' ').trim()
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized
}

function extractError(error: RpcResponse['error'], fallback: string): CodexRpcError {
  if (!isObject(error)) {
    return new CodexRpcError(fallback)
  }
  const message = typeof error.message === 'string' && error.message.trim() ? error.message : fallback
  const code = typeof error.code === 'number' ? error.code : -32000
  return new CodexRpcError(sanitizeDiagnostic(message, 1200), code, error.data)
}

export class CodexClient {
  private readonly binaryPath: string
  private readonly version?: string
  private readonly cwd?: string
  private readonly env?: NodeJS.ProcessEnv
  private readonly extraArgs: string[]
  private readonly requestTimeoutMs: number
  private readonly startupTimeoutMs: number
  private readonly handlers: CodexClientHandlers
  private child: ChildProcessWithoutNullStreams | null = null
  private decoder: JsonlDecoder | null = null
  private nextId = 1
  private readonly pendingRpc = new Map<string, PendingRpc>()
  private readonly pendingServerRequests = new Map<string, PendingServerRequest>()
  private stderrTail = ''
  private stopping = false
  private connected = false
  private status: CodexStatus
  private initializeInfo: Record<string, unknown> = {}
  private exitWaiters: Array<() => void> = []

  constructor(options: CodexClientOptions) {
    this.binaryPath = options.binaryPath
    this.version = options.version
    this.cwd = options.cwd
    this.env = options.env
    this.extraArgs = options.extraArgs ?? []
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000
    this.startupTimeoutMs = options.startupTimeoutMs ?? 20_000
    this.handlers = options.handlers ?? {}
    this.status = { state: 'disconnected', binaryPath: options.binaryPath, version: options.version }
  }

  getStatus(): CodexStatus {
    return { ...this.status }
  }

  async start(): Promise<CodexStatus> {
    if (this.child && this.connected) {
      return this.getStatus()
    }
    this.stopping = false
    this.connected = false
    this.stderrTail = ''
    this.setStatus({ state: 'starting', binaryPath: this.binaryPath, version: this.version })

    let child: ChildProcessWithoutNullStreams
    try {
      child = spawn(this.binaryPath, ['app-server', '--listen', 'stdio://', ...this.extraArgs], {
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: this.cwd,
        env: this.env ?? process.env,
        windowsHide: true
      })
    } catch (error) {
      const message = error instanceof Error ? sanitizeDiagnostic(error.message) : '无法启动 Codex 服务'
      this.setStatus({ state: 'error', error: message, binaryPath: this.binaryPath, version: this.version })
      throw new Error(message)
    }

    this.child = child
    const decoder = new JsonlDecoder((line) => this.handleLine(line), {
      maxBufferBytes: MAX_MESSAGE_BYTES,
      onOverflow: () => {
        this.emitSyntheticWarning('收到过大的 Codex 响应，已丢弃该行。')
      }
    })
    this.decoder = decoder

    child.stdout.on('data', (chunk: Buffer) => decoder.push(chunk))
    child.stdout.on('end', () => decoder.end())
    child.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = `${this.stderrTail}${chunk.toString('utf8')}`.slice(-STDERR_TAIL_LIMIT)
    })
    child.stdin.on('error', () => {
      // Exit handling below turns broken pipes into a readable connection error.
    })
    child.once('error', (error) => {
      this.handleExit(null, null, sanitizeDiagnostic(error.message))
    })
    child.once('exit', (code, signal) => {
      this.handleExit(code, signal)
    })

    try {
      const initialize = await this.sendRequest(
        'initialize',
        {
          clientInfo: DEFAULT_CLIENT_INFO,
          capabilities: {
            experimentalApi: true,
            requestAttestation: false
          }
        },
        this.startupTimeoutMs
      )
      if (isObject(initialize)) {
        this.initializeInfo = initialize
      }
      this.sendRaw({ jsonrpc: '2.0', method: 'initialized' })
      this.connected = true
      const userAgent = typeof this.initializeInfo.userAgent === 'string' ? this.initializeInfo.userAgent : undefined
      const codexHome = typeof this.initializeInfo.codexHome === 'string' ? this.initializeInfo.codexHome : undefined
      this.setStatus({
        state: 'connected',
        binaryPath: this.binaryPath,
        version: this.version,
        userAgent,
        codexHome
      })
      return this.getStatus()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Codex 初始化失败'
      this.setStatus({ state: 'error', error: message, binaryPath: this.binaryPath, version: this.version })
      await this.stopChild()
      throw new Error(message)
    }
  }

  async stop(): Promise<void> {
    this.stopping = true
    this.connected = false
    await this.stopChild()
    this.clearPending('Codex 连接已关闭')
  }

  async request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    return (await this.sendRequest(method, params, timeoutMs)) as T
  }

  notify(method: string, params?: unknown): void {
    const payload: Record<string, unknown> = { jsonrpc: '2.0', method }
    if (params !== undefined) {
      payload.params = params
    }
    this.sendRaw(payload)
  }

  respondServerRequest(requestId: RpcId, rawResult: unknown): void {
    const key = idKey(requestId)
    const pending = this.pendingServerRequests.get(key)
    if (!pending) {
      throw new Error('该请求已处理或已过期')
    }
    const normalized = normalizeServerRequestResponse(pending.method, pending.params, rawResult)
    this.sendRaw({ jsonrpc: '2.0', id: pending.id, result: normalized })
    this.pendingServerRequests.delete(key)
  }

  rejectServerRequest(requestId: RpcId, message: string): void {
    const key = idKey(requestId)
    const pending = this.pendingServerRequests.get(key)
    if (!pending) {
      throw new Error('该请求已处理或已过期')
    }
    const cleanMessage = sanitizeDiagnostic(message || '用户取消了该请求', 1000)
    this.sendRaw({
      jsonrpc: '2.0',
      id: pending.id,
      error: { code: -32000, message: cleanMessage }
    })
    this.pendingServerRequests.delete(key)
  }

  private setStatus(next: CodexStatus): void {
    this.status = { ...next }
    this.handlers.onStatus?.(this.getStatus())
  }

  private sendRequest(method: string, params?: unknown, timeoutMs = this.requestTimeoutMs): Promise<unknown> {
    if (!this.child || this.child.killed || !this.child.stdin.writable) {
      return Promise.reject(new Error('Codex app-server 尚未连接'))
    }
    const id = this.nextId++
    const key = idKey(id)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpc.delete(key)
        reject(new Error(`Codex 请求超时：${method}`))
      }, timeoutMs)
      timer.unref?.()
      this.pendingRpc.set(key, { resolve, reject, timer, method })
      try {
        this.sendRaw({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })
      } catch (error) {
        clearTimeout(timer)
        this.pendingRpc.delete(key)
        reject(error instanceof Error ? error : new Error('无法发送 Codex 请求'))
      }
    })
  }

  private sendRaw(payload: Record<string, unknown>): void {
    const child = this.child
    if (!child || child.killed || !child.stdin.writable) {
      throw new Error('Codex app-server 连接已断开')
    }
    const serialized = JSON.stringify(payload)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_MESSAGE_BYTES) {
      throw new Error('请求体过大')
    }
    child.stdin.write(`${serialized}\n`)
  }

  private handleLine(line: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      this.emitSyntheticWarning('Codex 返回了无法解析的数据，已忽略。')
      return
    }
    if (!isObject(parsed)) {
      return
    }

    const hasId = typeof parsed.id === 'string' || typeof parsed.id === 'number'
    const hasMethod = typeof parsed.method === 'string'

    if (hasId && hasMethod) {
      this.handleServerRequest(parsed.id as JsonRpcId, parsed.method as string, parsed.params)
      return
    }
    if (hasId && ('result' in parsed || 'error' in parsed)) {
      this.handleRpcResponse(parsed as unknown as RpcResponse)
      return
    }
    if (hasMethod) {
      this.handleNotification(parsed.method as string, parsed.params)
    }
  }

  private handleRpcResponse(response: RpcResponse): void {
    const key = idKey(response.id)
    const pending = this.pendingRpc.get(key)
    if (!pending) {
      return
    }
    clearTimeout(pending.timer)
    this.pendingRpc.delete(key)
    if (response.error) {
      pending.reject(extractError(response.error, `Codex 请求失败：${pending.method}`))
      return
    }
    pending.resolve(response.result)
  }

  private handleServerRequest(id: JsonRpcId, method: string, rawParams: unknown): void {
    const params = isObject(rawParams) ? rawParams : {}
    if (!isSupportedServerRequest(method)) {
      this.sendRaw({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: 'ccli-dsh 暂不支持此服务器请求，已安全拒绝' }
      })
      this.emitSyntheticWarning('Codex 请求了当前界面尚不支持的能力，已安全拒绝。')
      return
    }
    this.pendingServerRequests.set(idKey(id), { id, method, params })
    this.handlers.onServerRequest?.({ id, method, params })
  }

  private handleNotification(method: string, rawParams: unknown): void {
    const params = isObject(rawParams) ? rawParams : {}
    if (method === 'serverRequest/resolved') {
      const requestId = params.requestId
      if (typeof requestId === 'string' || typeof requestId === 'number') {
        this.pendingServerRequests.delete(idKey(requestId))
        this.handlers.onServerRequestResolved?.(requestId)
      }
      return
    }
    this.handlers.onNotification?.({ method, params })
  }

  private emitSyntheticWarning(message: string): void {
    this.handlers.onNotification?.({ method: 'warning', params: { message, threadId: null } })
  }

  private clearPending(message: string): void {
    for (const pending of this.pendingRpc.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error(message))
    }
    this.pendingRpc.clear()
    if (this.pendingServerRequests.size > 0) {
      this.pendingServerRequests.clear()
      this.handlers.onServerRequestsCleared?.()
    }
  }

  private handleExit(code: number | null, signal: NodeJS.Signals | null, spawnError?: string): void {
    if (!this.child) {
      return
    }
    const wasStopping = this.stopping
    const hadConnected = this.connected
    this.child = null
    this.connected = false
    this.decoder?.end()
    this.decoder = null
    this.clearPending('Codex app-server 已断开连接')
    for (const waiter of this.exitWaiters) {
      waiter()
    }
    this.exitWaiters = []
    if (wasStopping) {
      return
    }

    const lastStderrLine = sanitizeDiagnostic(
      this.stderrTail
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-2)
        .join(' ')
    )
    const detail = spawnError
      ? sanitizeDiagnostic(spawnError)
      : code !== null
        ? `进程退出（代码 ${code}）${lastStderrLine ? `：${lastStderrLine}` : ''}`
        : `进程被信号 ${signal ?? '未知'} 终止`
    this.setStatus({
      state: hadConnected ? 'disconnected' : 'error',
      error: detail,
      binaryPath: this.binaryPath,
      version: this.version
    })
    this.handlers.onExit?.({ code, signal, error: spawnError })
  }

  private async stopChild(): Promise<void> {
    const child = this.child
    if (!child) {
      return
    }
    const exited = new Promise<void>((resolve) => {
      this.exitWaiters.push(resolve)
    })
    try {
      child.stdin.end()
    } catch {
      // The process may already be gone.
    }
    try {
      child.kill('SIGTERM')
    } catch {
      // Ignore kill errors on already-exited processes.
    }
    const timeout = new Promise<'timeout'>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), 1500)
      timer.unref?.()
    })
    const first = await Promise.race([exited.then(() => 'exited' as const), timeout])
    if (first === 'timeout' && this.child) {
      try {
        child.kill('SIGKILL')
      } catch {
        // Ignore kill errors.
      }
      await Promise.race([
        exited,
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 500)
          timer.unref?.()
        })
      ])
    }
    if (this.child === child) {
      this.child = null
      this.connected = false
    }
  }
}
