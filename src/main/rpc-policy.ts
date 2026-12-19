import { isAbsolute, resolve } from 'node:path'
import type { AllowedRpcMethod, ApprovalPolicy, SandboxMode } from '../shared/protocol'

type Params = Record<string, unknown>

const APPROVAL_POLICIES: readonly ApprovalPolicy[] = ['untrusted', 'on-request', 'never']
const SANDBOX_MODES: readonly SandboxMode[] = ['read-only', 'workspace-write', 'danger-full-access']
const MAX_TEXT_BYTES = 256 * 1024

function isRecord(value: unknown): value is Params {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requireRecord(value: unknown): Params {
  if (!isRecord(value)) {
    throw new Error('请求参数格式无效')
  }
  return value
}

function optionalString(value: unknown, label: string, maxLength = 512): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new Error(`${label} 必须是字符串`)
  }
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > maxLength) {
    throw new Error(`${label} 长度无效`)
  }
  return trimmed
}

function requiredString(value: unknown, label: string, maxLength = 512): string {
  const result = optionalString(value, label, maxLength)
  if (!result) {
    throw new Error(`缺少 ${label}`)
  }
  return result
}

function optionalAbsolutePath(value: unknown, label: string): string | undefined {
  const path = optionalString(value, label, 4096)
  if (!path) {
    return undefined
  }
  if (!isAbsolute(path)) {
    throw new Error(`${label} 必须是绝对路径`)
  }
  return resolve(path)
}

function optionalStringArray(
  value: unknown,
  label: string,
  maxItems = 50,
  maxLength = 512
): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new Error(`${label} 格式无效`)
  }
  return value.map((entry) => {
    if (typeof entry !== 'string') {
      throw new Error(`${label} 格式无效`)
    }
    const trimmed = entry.trim()
    if (!trimmed || trimmed.length > maxLength) {
      throw new Error(`${label} 长度无效`)
    }
    return trimmed
  })
}

function optionalAbsolutePathArray(
  value: unknown,
  label: string,
  maxItems = 50
): string[] | undefined {
  const values = optionalStringArray(value, label, maxItems, 4096)
  if (!values) return undefined
  return values.map((entry) => {
    if (!isAbsolute(entry)) {
      throw new Error(`${label} 必须是绝对路径`)
    }
    return resolve(entry)
  })
}

function requiredAbsolutePath(value: unknown, label: string): string {
  const result = optionalAbsolutePath(value, label)
  if (!result) throw new Error(`缺少 ${label}`)
  return result
}

function requiredStringArray(
  value: unknown,
  label: string,
  maxItems = 100,
  maxLength = 4096
): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxItems) {
    throw new Error(`${label} 无效`)
  }
  return value.map((entry) => {
    if (typeof entry !== 'string' || !entry.trim() || entry.length > maxLength) {
      throw new Error(`${label} 条目无效`)
    }
    return entry
  })
}

function optionalBase64(value: unknown, label: string, maxBytes = 1024 * 1024): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`${label} 无效`)
  if (value.length === 0) return ''
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error(`${label} 不是 base64`)
  if (Buffer.byteLength(value, 'utf8') > maxBytes * 2) throw new Error(`${label} 过大`)
  return value
}

function requiredBase64(value: unknown, label: string, maxBytes = 1024 * 1024): string {
  const result = optionalBase64(value, label, maxBytes)
  if (!result) throw new Error(`缺少 ${label}`)
  return result
}

function optionalTerminalSize(value: unknown, label: string): { rows: number; cols: number } | undefined {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) throw new Error(`${label} 无效`)
  const rows = value.rows
  const cols = value.cols
  if (
    typeof rows !== 'number' || !Number.isInteger(rows) || rows < 1 || rows > 500 ||
    typeof cols !== 'number' || !Number.isInteger(cols) || cols < 1 || cols > 1000
  ) {
    throw new Error(`${label} 无效`)
  }
  return { rows, cols }
}

function requiredTerminalSize(value: unknown, label: string): { rows: number; cols: number } {
  const result = optionalTerminalSize(value, label)
  if (!result) throw new Error(`缺少 ${label}`)
  return result
}

function optionalEnv(value: unknown, label: string): Record<string, string | null> | undefined {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) throw new Error(`${label} 无效`)
  const result: Record<string, string | null> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (!key || key.length > 256 || Object.keys(result).length >= 100) {
      throw new Error(`${label} 无效`)
    }
    if (entry === null) {
      result[key] = null
      continue
    }
    if (typeof entry !== 'string' || entry.length > 4096) {
      throw new Error(`${label} 无效`)
    }
    result[key] = entry
  }
  return result
}

function optionalApprovalPolicy(value: unknown): ApprovalPolicy | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string' || !APPROVAL_POLICIES.includes(value as ApprovalPolicy)) {
    throw new Error('审批策略无效')
  }
  return value as ApprovalPolicy
}

function optionalSandboxMode(value: unknown): SandboxMode | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string' || !SANDBOX_MODES.includes(value as SandboxMode)) {
    throw new Error('沙箱模式无效')
  }
  return value as SandboxMode
}

function normalizeInput(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) {
    throw new Error('消息内容无效')
  }
  let totalBytes = 0
  const inputs: Array<Record<string, unknown>> = []
  for (const entry of raw) {
    if (!isRecord(entry)) {
      throw new Error('当前界面只支持文本消息')
    }
    if (entry.type === 'localImage') {
      const path = optionalAbsolutePath(entry.path, '图片路径')
      if (!path) {
        throw new Error('图片路径无效')
      }
      inputs.push({ type: 'localImage', path })
      continue
    }
    if (entry.type === 'image') {
      if (typeof entry.url === 'string' && /^https?:\/\//i.test(entry.url)) {
        inputs.push({ type: 'image', url: entry.url })
        continue
      }
      if (typeof entry.fileId === 'string' && entry.fileId.length > 0) {
        inputs.push({ type: 'image', fileId: entry.fileId })
        continue
      }
      throw new Error('图片输入无效')
    }
    if (entry.type === 'skill') {
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      const path = optionalAbsolutePath(entry.path, '技能路径')
      if (!name || !path) {
        throw new Error('技能输入无效')
      }
      inputs.push({ type: 'skill', name, path })
      continue
    }
    if (entry.type === 'mention') {
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      const path = optionalAbsolutePath(entry.path, '提及路径')
      if (!name || !path) {
        throw new Error('提及路径无效')
      }
      inputs.push({ type: 'mention', name, path })
      continue
    }
    if (entry.type !== 'text' || typeof entry.text !== 'string') {
      throw new Error('当前界面只支持文本、图片、技能、文件提及消息')
    }
    const text = entry.text
    if (!text.trim()) {
      throw new Error('消息不能为空')
    }
    totalBytes += Buffer.byteLength(text, 'utf8')
    if (totalBytes > MAX_TEXT_BYTES) {
      throw new Error('消息过长')
    }
    inputs.push({ type: 'text', text, text_elements: [] })
  }
  return inputs
}

function optionalPositiveInteger(value: unknown, label: string, max = 500): number | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${label} 无效`)
  }
  return value
}

function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw new Error(`${label} 无效`)
  }
  return value
}

function normalizeTurnSandboxPolicy(raw: unknown): Params | undefined {
  if (raw === undefined || raw === null) {
    return undefined
  }
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    throw new Error('沙箱策略格式无效')
  }
  if (raw.type === 'dangerFullAccess') {
    return { type: 'dangerFullAccess' }
  }
  if (raw.type === 'readOnly') {
    return { type: 'readOnly', networkAccess: raw.networkAccess === true }
  }
  if (raw.type === 'workspaceWrite') {
    const writableRoots: string[] = []
    if (raw.writableRoots !== undefined && raw.writableRoots !== null) {
      if (!Array.isArray(raw.writableRoots) || raw.writableRoots.length > 20) {
        throw new Error('可写目录列表无效')
      }
      for (const root of raw.writableRoots) {
        const normalized = optionalAbsolutePath(root, '可写目录')
        if (normalized) {
          writableRoots.push(normalized)
        }
      }
    }
    return {
      type: 'workspaceWrite',
      writableRoots,
      networkAccess: raw.networkAccess === true,
      excludeTmpdirEnvVar: raw.excludeTmpdirEnvVar === true,
      excludeSlashTmp: raw.excludeSlashTmp === true
    }
  }
  throw new Error('不支持的沙箱策略')
}

export function validateRpcCall(method: AllowedRpcMethod, rawParams: unknown): Params {
  const params = rawParams === undefined || rawParams === null ? {} : requireRecord(rawParams)
  const clean: Params = {}

  switch (method) {
    case 'model/list': {
      const limit = optionalPositiveInteger(params.limit, '模型列表数量', 200)
      const includeHidden = optionalBoolean(params.includeHidden, 'includeHidden')
      const modelProvider = optionalString(params.modelProvider, '模型提供方', 128)
      if (limit !== undefined) clean.limit = limit
      if (includeHidden !== undefined) clean.includeHidden = includeHidden
      if (modelProvider) clean.modelProvider = modelProvider
      return clean
    }
    case 'modelProvider/list':
      return clean
    case 'config/read': {
      const includeLayers = optionalBoolean(params.includeLayers, 'includeLayers')
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      if (includeLayers !== undefined) clean.includeLayers = includeLayers
      if (cwd) clean.cwd = cwd
      return clean
    }
    case 'thread/list': {
      const limit = optionalPositiveInteger(params.limit, '会话列表数量', 200)
      const cursor = optionalString(params.cursor, 'cursor', 1024)
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      const searchTerm = optionalString(params.searchTerm, '搜索内容', 200)
      const archived = optionalBoolean(params.archived, 'archived')
      const useStateDbOnly = optionalBoolean(params.useStateDbOnly, 'useStateDbOnly')
      const modelProviders = optionalStringArray(params.modelProviders, '模型提供方', 50, 128)
      if (limit !== undefined) clean.limit = limit
      if (cursor) clean.cursor = cursor
      if (cwd) clean.cwd = cwd
      if (searchTerm) clean.searchTerm = searchTerm
      if (archived !== undefined) clean.archived = archived
      if (useStateDbOnly !== undefined) clean.useStateDbOnly = useStateDbOnly
      if (modelProviders) clean.modelProviders = modelProviders
      if (params.sortKey === 'updated_at' || params.sortKey === 'created_at' || params.sortKey === 'recency_at') {
        clean.sortKey = params.sortKey
      }
      if (params.sortDirection === 'asc' || params.sortDirection === 'desc') {
        clean.sortDirection = params.sortDirection
      }
      return clean
    }
    case 'thread/start': {
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      const model = optionalString(params.model, '模型', 128)
      const modelProvider = optionalString(params.modelProvider, '模型提供方', 128)
      const approvalPolicy = optionalApprovalPolicy(params.approvalPolicy)
      const sandbox = optionalSandboxMode(params.sandbox)
      if (cwd) clean.cwd = cwd
      if (model) clean.model = model
      if (modelProvider) clean.modelProvider = modelProvider
      if (approvalPolicy) clean.approvalPolicy = approvalPolicy
      if (sandbox) clean.sandbox = sandbox
      return clean
    }
    case 'thread/resume': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      const model = optionalString(params.model, '模型', 128)
      const modelProvider = optionalString(params.modelProvider, '模型提供方', 128)
      const approvalPolicy = optionalApprovalPolicy(params.approvalPolicy)
      const sandbox = optionalSandboxMode(params.sandbox)
      const excludeTurns = optionalBoolean(params.excludeTurns, 'excludeTurns')
      if (cwd) clean.cwd = cwd
      if (model) clean.model = model
      if (modelProvider) clean.modelProvider = modelProvider
      if (approvalPolicy) clean.approvalPolicy = approvalPolicy
      if (sandbox) clean.sandbox = sandbox
      if (excludeTurns !== undefined) clean.excludeTurns = excludeTurns
      return clean
    }
    case 'thread/read': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      clean.includeTurns = true
      return clean
    }
    case 'thread/turns/list': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      const limit = optionalPositiveInteger(params.limit, '数量', 200)
      const cursor = optionalString(params.cursor, 'cursor', 1024)
      if (limit !== undefined) clean.limit = limit
      if (cursor) clean.cursor = cursor
      if (params.sortDirection === 'asc' || params.sortDirection === 'desc') {
        clean.sortDirection = params.sortDirection
      }
      if (params.itemsView === 'full' || params.itemsView === 'summary') {
        clean.itemsView = params.itemsView
      }
      return clean
    }
    case 'thread/items/list': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      const turnId = optionalString(params.turnId, 'turnId', 256)
      const limit = optionalPositiveInteger(params.limit, '数量', 200)
      const cursor = optionalString(params.cursor, 'cursor', 1024)
      if (turnId) clean.turnId = turnId
      if (limit !== undefined) clean.limit = limit
      if (cursor) clean.cursor = cursor
      if (params.sortDirection === 'asc' || params.sortDirection === 'desc') {
        clean.sortDirection = params.sortDirection
      }
      return clean
    }
    case 'thread/fork': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      const model = optionalString(params.model, '模型', 128)
      const modelProvider = optionalString(params.modelProvider, '模型提供方', 128)
      const approvalPolicy = optionalApprovalPolicy(params.approvalPolicy)
      const sandbox = optionalSandboxMode(params.sandbox)
      if (cwd) clean.cwd = cwd
      if (model) clean.model = model
      if (modelProvider) clean.modelProvider = modelProvider
      if (approvalPolicy) clean.approvalPolicy = approvalPolicy
      if (sandbox) clean.sandbox = sandbox
      return clean
    }
    case 'thread/name/set': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      clean.name = requiredString(params.name, '会话标题', 160)
      return clean
    }
    case 'thread/archive': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      return clean
    }
    case 'thread/unarchive': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      return clean
    }
    case 'thread/compact/start': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      return clean
    }
    case 'thread/goal/get': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      return clean
    }
    case 'thread/goal/clear': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      return clean
    }
    case 'thread/goal/set': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      if (params.objective === null) {
        clean.objective = null
      } else {
        const objective = optionalString(params.objective, '目标', 2000)
        if (objective) clean.objective = objective
      }
      if (params.status === 'active' || params.status === 'paused' || params.status === 'complete') {
        clean.status = params.status
      }
      const tokenBudget = optionalPositiveInteger(params.tokenBudget, 'Token 预算', 100_000_000)
      if (tokenBudget !== undefined) clean.tokenBudget = tokenBudget
      return clean
    }
    case 'thread/revert': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      clean.beforeTurnId = requiredString(params.beforeTurnId, '回滚轮次', 256)
      return clean
    }
    case 'review/start': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      const target = params.target
      if (!isRecord(target) || target.type !== 'uncommittedChanges') {
        throw new Error('当前仅支持审查未提交改动')
      }
      clean.target = { type: 'uncommittedChanges' }
      clean.delivery = 'inline'
      return clean
    }
    case 'thread/delete': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      return clean
    }
    case 'turn/start': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      clean.input = normalizeInput(params.input)
      const clientUserMessageId = optionalString(params.clientUserMessageId, '消息 ID', 160)
      const model = optionalString(params.model, '模型', 128)
      const effort = optionalString(params.effort, '推理强度', 64)
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      const approvalPolicy = optionalApprovalPolicy(params.approvalPolicy)
      const sandboxPolicy = normalizeTurnSandboxPolicy(params.sandboxPolicy)
      if (clientUserMessageId) clean.clientUserMessageId = clientUserMessageId
      if (model) clean.model = model
      if (effort) clean.effort = effort
      if (cwd) clean.cwd = cwd
      if (approvalPolicy) clean.approvalPolicy = approvalPolicy
      if (sandboxPolicy) clean.sandboxPolicy = sandboxPolicy
      return clean
    }
    case 'turn/steer': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      clean.expectedTurnId = requiredString(params.expectedTurnId, 'expectedTurnId', 256)
      clean.input = normalizeInput(params.input)
      const clientUserMessageId = optionalString(params.clientUserMessageId, '消息 ID', 160)
      if (clientUserMessageId) clean.clientUserMessageId = clientUserMessageId
      return clean
    }
    case 'turn/interrupt': {
      clean.threadId = requiredString(params.threadId, 'threadId', 256)
      clean.turnId = requiredString(params.turnId, 'turnId', 256)
      return clean
    }
    case 'config/mcpServer/reload': {
      return clean
    }
    case 'plugin/list': {
      const cwds = optionalAbsolutePathArray(params.cwds, '工作目录')
      const marketplaceKinds = optionalStringArray(params.marketplaceKinds, '市场类型', 20, 64)
      const forceRefetch = optionalBoolean(params.forceRefetch, 'forceRefetch')
      if (cwds) clean.cwds = cwds
      if (marketplaceKinds) clean.marketplaceKinds = marketplaceKinds
      if (forceRefetch !== undefined) clean.forceRefetch = forceRefetch
      return clean
    }
    case 'plugin/installed': {
      const cwds = optionalAbsolutePathArray(params.cwds, '工作目录')
      const installSuggestionPluginNames = optionalStringArray(
        params.installSuggestionPluginNames,
        '安装建议插件',
        100,
        256
      )
      if (cwds) clean.cwds = cwds
      if (installSuggestionPluginNames) clean.installSuggestionPluginNames = installSuggestionPluginNames
      return clean
    }
    case 'plugin/read': {
      clean.pluginName = requiredString(params.pluginName, '插件名', 256)
      const marketplacePath = optionalAbsolutePath(params.marketplacePath, '市场路径')
      const remoteMarketplaceName = optionalString(params.remoteMarketplaceName, '市场名', 256)
      if (marketplacePath) clean.marketplacePath = marketplacePath
      if (remoteMarketplaceName) clean.remoteMarketplaceName = remoteMarketplaceName
      return clean
    }
    case 'plugin/search': {
      clean.searchTerm = requiredString(params.searchTerm, '搜索词', 200)
      const scope = params.scope
      if (scope === 'global' || scope === 'workspace' || scope === 'personal') {
        clean.scope = scope
      }
      const cwds = optionalAbsolutePathArray(params.cwds, '工作目录')
      const cursor = optionalString(params.cursor, 'cursor', 1024)
      const limit = optionalPositiveInteger(params.limit, '数量', 100)
      if (cwds) clean.cwds = cwds
      if (cursor) clean.cursor = cursor
      if (limit !== undefined) clean.limit = limit
      return clean
    }
    case 'plugin/install': {
      clean.pluginName = requiredString(params.pluginName, '插件名', 256)
      const marketplacePath = optionalAbsolutePath(params.marketplacePath, '市场路径')
      const remoteMarketplaceName = optionalString(params.remoteMarketplaceName, '市场名', 256)
      const installAttemptId = optionalString(params.installAttemptId, '安装ID', 128)
      if (marketplacePath) clean.marketplacePath = marketplacePath
      if (remoteMarketplaceName) clean.remoteMarketplaceName = remoteMarketplaceName
      if (installAttemptId) clean.installAttemptId = installAttemptId
      return clean
    }
    case 'plugin/uninstall': {
      clean.pluginId = requiredString(params.pluginId, '插件ID', 512)
      return clean
    }
    case 'plugin/reconcile': {
      const reason = optionalString(params.reason, '原因', 500)
      if (reason) clean.reason = reason
      return clean
    }
    case 'marketplace/add': {
      clean.source = requiredString(params.source, '市场来源', 2048)
      const refName = optionalString(params.refName, '引用名', 256)
      const sparsePaths = optionalStringArray(params.sparsePaths, '稀疏路径', 50, 1024)
      if (refName) clean.refName = refName
      if (sparsePaths) clean.sparsePaths = sparsePaths
      return clean
    }
    case 'marketplace/remove': {
      clean.marketplaceName = requiredString(params.marketplaceName, '市场名', 256)
      return clean
    }
    case 'marketplace/upgrade': {
      const marketplaceName = optionalString(params.marketplaceName, '市场名', 256)
      if (marketplaceName) clean.marketplaceName = marketplaceName
      return clean
    }
    case 'skills/list': {
      const cwds = optionalAbsolutePathArray(params.cwds, '工作目录')
      const forceReload = optionalBoolean(params.forceReload, 'forceReload')
      if (cwds) clean.cwds = cwds
      if (forceReload !== undefined) clean.forceReload = forceReload
      return clean
    }
    case 'skills/config/write': {
      const enabled = optionalBoolean(params.enabled, 'enabled')
      if (enabled === undefined) throw new Error('缺少 enabled')
      clean.enabled = enabled
      const skillPath = optionalAbsolutePath(params.path, '技能路径')
      const name = optionalString(params.name, '技能名', 256)
      if (skillPath) clean.path = skillPath
      if (name) clean.name = name
      return clean
    }
    case 'skills/extraRoots/set': {
      const extraRoots = optionalAbsolutePathArray(params.extraRoots, '额外技能目录', 50)
      if (!extraRoots) throw new Error('缺少 extraRoots')
      clean.extraRoots = extraRoots
      return clean
    }
    case 'hooks/list': {
      const cwds = optionalAbsolutePathArray(params.cwds, '工作目录')
      const threadId = optionalString(params.threadId, 'threadId', 256)
      if (cwds) clean.cwds = cwds
      if (threadId) clean.threadId = threadId
      return clean
    }
    case 'mcpServerStatus/list': {
      const cursor = optionalString(params.cursor, 'cursor', 1024)
      const limit = optionalPositiveInteger(params.limit, '数量', 200)
      const detail = params.detail
      if (detail === 'full' || detail === 'toolsAndAuthOnly') clean.detail = detail
      const threadId = optionalString(params.threadId, 'threadId', 256)
      const serverName = optionalString(params.serverName, '服务器名', 256)
      const connectorId = optionalString(params.connectorId, '连接器ID', 256)
      const environmentId = optionalString(params.environmentId, '环境ID', 256)
      if (cursor) clean.cursor = cursor
      if (limit !== undefined) clean.limit = limit
      if (threadId) clean.threadId = threadId
      if (serverName) clean.serverName = serverName
      if (connectorId) clean.connectorId = connectorId
      if (environmentId) clean.environmentId = environmentId
      return clean
    }
    case 'command/exec': {
      clean.command = requiredStringArray(params.command, '命令')
      const processId = optionalString(params.processId, '进程ID', 128)
      const tty = optionalBoolean(params.tty, 'tty')
      const streamStdin = optionalBoolean(params.streamStdin, 'streamStdin')
      const streamStdoutStderr = optionalBoolean(params.streamStdoutStderr, 'streamStdoutStderr')
      const outputBytesCap = optionalPositiveInteger(params.outputBytesCap, '输出上限', 100_000_000)
      const disableOutputCap = optionalBoolean(params.disableOutputCap, 'disableOutputCap')
      const disableTimeout = optionalBoolean(params.disableTimeout, 'disableTimeout')
      const timeoutMs = optionalPositiveInteger(params.timeoutMs, '超时', 3_600_000)
      const cwd = optionalAbsolutePath(params.cwd, '工作目录')
      const env = optionalEnv(params.env, '环境变量')
      const size = optionalTerminalSize(params.size, '终端尺寸')
      const permissionProfile = optionalString(params.permissionProfile, '权限配置', 128)
      if (processId) clean.processId = processId
      if (tty !== undefined) clean.tty = tty
      if (streamStdin !== undefined) clean.streamStdin = streamStdin
      if (streamStdoutStderr !== undefined) clean.streamStdoutStderr = streamStdoutStderr
      if (outputBytesCap !== undefined) clean.outputBytesCap = outputBytesCap
      if (disableOutputCap !== undefined) clean.disableOutputCap = disableOutputCap
      if (disableTimeout !== undefined) clean.disableTimeout = disableTimeout
      if (timeoutMs !== undefined) clean.timeoutMs = timeoutMs
      if (cwd) clean.cwd = cwd
      if (env) clean.env = env
      if (size) clean.size = size
      if (params.sandboxPolicy !== undefined && params.sandboxPolicy !== null) {
        clean.sandboxPolicy = normalizeTurnSandboxPolicy(params.sandboxPolicy)
      }
      if (permissionProfile) clean.permissionProfile = permissionProfile
      return clean
    }
    case 'command/exec/write': {
      clean.processId = requiredString(params.processId, '进程ID', 128)
      const deltaBase64 = optionalBase64(params.deltaBase64, '输入内容', 1024 * 1024)
      const closeStdin = optionalBoolean(params.closeStdin, 'closeStdin')
      if (deltaBase64 !== undefined) clean.deltaBase64 = deltaBase64
      if (closeStdin !== undefined) clean.closeStdin = closeStdin
      return clean
    }
    case 'command/exec/resize': {
      clean.processId = requiredString(params.processId, '进程ID', 128)
      clean.size = requiredTerminalSize(params.size, '终端尺寸')
      return clean
    }
    case 'command/exec/terminate': {
      clean.processId = requiredString(params.processId, '进程ID', 128)
      return clean
    }
    case 'fs/readDirectory': {
      clean.path = requiredAbsolutePath(params.path, '目录路径')
      return clean
    }
    case 'fs/readFile': {
      clean.path = requiredAbsolutePath(params.path, '文件路径')
      return clean
    }
    case 'fs/writeFile': {
      clean.path = requiredAbsolutePath(params.path, '文件路径')
      clean.dataBase64 = requiredBase64(params.dataBase64, '文件内容', 20 * 1024 * 1024)
      return clean
    }
    case 'fs/getMetadata': {
      clean.path = requiredAbsolutePath(params.path, '路径')
      return clean
    }
    case 'fs/createDirectory': {
      clean.path = requiredAbsolutePath(params.path, '目录路径')
      const recursive = optionalBoolean(params.recursive, 'recursive')
      if (recursive !== undefined) clean.recursive = recursive
      return clean
    }
    default: {
      const exhaustive: never = method
      throw new Error(`不支持的 RPC 方法：${String(exhaustive)}`)
    }
  }
}

export function isValidAllowedMethod(method: unknown, allowed: readonly string[]): method is AllowedRpcMethod {
  return typeof method === 'string' && allowed.includes(method)
}
