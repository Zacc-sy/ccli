import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  session,
  shell,
  Tray,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions
} from 'electron'
import {
  ALLOWED_RPC_METHODS,
  type AllowedRpcMethod,
  type AppSettings,
  type BootstrapData,
  type CcliBridge,
  type CodexBridgeEvent,
  type CodexModel,
  type CodexNotification,
  type CodexStatus,
  type ConfigReadResponse,
  type ModelProviderListResponse,
  type ModelProviderSummary,
  type PluginCatalogEntry,
  type PluginCatalogResponse,
  type RpcId,
  type ServerRequest,
  type UpdateProgress
} from '../shared/protocol'
import { resolveCodexBinary } from './codex-binary'
import { CodexClient, sanitizeDiagnostic } from './codex-client'
import {
  buildProviderCatalog,
  discoverProfiles,
  profileArgs,
  readModelsCache,
  type CodexProfile
} from './profiles'
import { isValidAllowedMethod, validateRpcCall } from './rpc-policy'
import { SettingsStore } from './settings'

const FORWARDED_NOTIFICATION_METHODS = new Set<string>([
  'turn/started',
  'turn/completed',
  'turn/plan/updated',
  'turn/diff/updated',
  'item/started',
  'item/completed',
  'item/agentMessage/delta',
  'item/plan/delta',
  'item/reasoning/summaryPartAdded',
  'item/reasoning/summaryTextDelta',
  'item/reasoning/textDelta',
  'item/commandExecution/outputDelta',
  'item/fileChange/outputDelta',
  'item/fileChange/patchUpdated',
  'item/mcpToolCall/progress',
  'thread/started',
  'thread/name/updated',
  'thread/status/changed',
  'thread/archived',
  'thread/deleted',
  'thread/tokenUsage/updated',
  'thread/settings/updated',
  'error',
  'warning',
  'command/exec/outputDelta',
  'mcpServer/startupStatus/updated'
])

const isDev = !app.isPackaged
const rendererDevUrl = process.env.ELECTRON_RENDERER_URL
const rendererFile = join(__dirname, '../renderer/index.html')
const rendererFileUrl = pathToFileURL(rendererFile).href
const preloadFile = join(__dirname, '../preload/index.js')
const iconFile = app.isPackaged
  ? join(process.resourcesPath, 'icon.png')
  : resolve(__dirname, '../../build/icon.png')

app.setName('ccli')

const defaultCwd = (() => {
  const cwd = process.cwd()
  return cwd && cwd !== '/' ? resolve(cwd) : homedir()
})()

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let client: CodexClient | null = null
let status: CodexStatus = { state: 'disconnected' }
let models: CodexModel[] = []
let openAiModels: CodexModel[] = []
let providers: ModelProviderSummary[] = []
let defaultProviderId = 'openai'
let configModel: string | null = null
let configProvider: string | null = null
let profileProvider: string | null = null
let profiles: CodexProfile[] = []
let currentProfileId = 'default'
let serviceStarted = false
let startPromise: Promise<void> | null = null
let quitting = false
let pluginCatalogCache: { at: number; data: PluginCatalogResponse } | null = null
let pluginCatalogFailure: { at: number; message: string } | null = null

const settingsStore = new SettingsStore(app.getPath('userData'), defaultCwd)

function broadcast(event: CodexBridgeEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send('ccli:event', event)
    }
  }
}

function updateStatus(next: CodexStatus): void {
  status = { ...next }
  broadcast({ type: 'status', status })
}

function normalizeModels(raw: unknown): CodexModel[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const normalized: CodexModel[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue
    }
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || typeof item.model !== 'string') {
      continue
    }
    const efforts = Array.isArray(item.supportedReasoningEfforts)
      ? item.supportedReasoningEfforts
          .filter(
            (effort): effort is Record<string, unknown> =>
              Boolean(effort) && typeof effort === 'object' && typeof (effort as Record<string, unknown>).reasoningEffort === 'string'
          )
          .map((effort) => ({
            reasoningEffort: String(effort.reasoningEffort),
            description: typeof effort.description === 'string' ? effort.description : ''
          }))
      : []
    normalized.push({
      id: item.id,
      model: item.model,
      displayName: typeof item.displayName === 'string' && item.displayName ? item.displayName : item.model,
      description: typeof item.description === 'string' ? item.description : '',
      hidden: item.hidden === true,
      isDefault: item.isDefault === true,
      defaultReasoningEffort: typeof item.defaultReasoningEffort === 'string' ? item.defaultReasoningEffort : (efforts[0]?.reasoningEffort ?? 'medium'),
      supportedReasoningEfforts: efforts
    })
  }
  return normalized
}

function normalizeProviders(raw: unknown): ModelProviderSummary[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const normalized: ModelProviderSummary[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue
    }
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || typeof item.name !== 'string') {
      continue
    }
    normalized.push({
      id: item.id,
      name: item.name,
      canEdit: item.canEdit === true,
      baseUrl: typeof item.baseUrl === 'string' ? item.baseUrl : null,
      settings: item.settings
    })
  }
  return normalized
}

function createClient(binaryPath: string, version?: string, extraArgs: string[] = []): CodexClient {
  return new CodexClient({
    binaryPath,
    version,
    extraArgs,
    cwd: homedir(),
    handlers: {
      onStatus: updateStatus,
      onNotification: (notification: CodexNotification) => {
        if (!FORWARDED_NOTIFICATION_METHODS.has(notification.method)) {
          return
        }
        broadcast({ type: 'notification', notification })
      },
      onServerRequest: (request: ServerRequest) => {
        broadcast({ type: 'server-request', request })
      },
      onServerRequestResolved: (requestId: RpcId) => {
        broadcast({ type: 'server-request-resolved', requestId })
      },
      onServerRequestsCleared: () => {
        broadcast({ type: 'server-requests-cleared' })
      }
    }
  })
}

async function startCodexService(): Promise<void> {
  if (startPromise) {
    return startPromise
  }
  startPromise = (async () => {
    serviceStarted = true
    const previous = client
    client = null
    if (previous) {
      await previous.stop().catch(() => undefined)
    }

    updateStatus({ state: 'starting' })
    let settings: AppSettings
    try {
      settings = await settingsStore.load()
    } catch {
      settings = {
        codexBinary: '',
        lastCwd: defaultCwd,
        profile: 'default',
        providerId: '',
        model: '',
        effort: '',
        modelOptions: {},
        providerBaseUrl: {},
        projects: [],
        archivedProjects: [],
        updateManifestUrl: ''
      }
    }

    let resolved: Awaited<ReturnType<typeof resolveCodexBinary>>
    try {
      resolved = await resolveCodexBinary(settings.codexBinary)
    } catch {
      resolved = null
    }
    if (!resolved) {
      models = []
      profiles = []
      currentProfileId = 'default'
      updateStatus({
        state: 'error',
        error: '未找到可用的 Codex CLI。请先安装 codex，或在设置中选择可执行文件。'
      })
      return
    }

    profiles = await discoverProfiles()
    const selectedProfile =
      profiles.find((profile) => profile.id === settings.profile) ??
      profiles.find((profile) => profile.id === 'default') ??
      profiles[0] ??
      null
    currentProfileId = selectedProfile?.id ?? 'default'
    profileProvider = selectedProfile?.modelProvider ?? null
    const extraArgs = profileArgs(selectedProfile, settings)

    const nextClient = createClient(resolved.path, resolved.version, extraArgs)
    client = nextClient
    try {
      await nextClient.start()
    } catch (error) {
      models = []
      if (client === nextClient) {
        updateStatus({
          state: 'error',
          error: sanitizeDiagnostic(error instanceof Error ? error.message : 'Codex 启动失败'),
          binaryPath: resolved.path,
          version: resolved.version
        })
      }
      return
    }

    try {
      const response = await nextClient.request<{ data?: unknown }>('model/list', { limit: 100 })
      models = normalizeModels(response?.data)
    } catch {
      models = []
      broadcast({
        type: 'notification',
        notification: { method: 'warning', params: { message: '已连接 Codex，但暂时无法读取模型列表。', threadId: null } }
      })
    }

    try {
      const response = await nextClient.request<ModelProviderListResponse>('modelProvider/list', {})
      providers = normalizeProviders(response?.data)
      defaultProviderId = typeof response?.defaultProviderId === 'string' ? response.defaultProviderId : 'openai'
    } catch {
      providers = []
      defaultProviderId = 'openai'
    }

    openAiModels = await readModelsCache()
    if (openAiModels.length === 0) {
      openAiModels = models
    }

    try {
      const response = await nextClient.request<ConfigReadResponse>('config/read', { includeLayers: false })
      const config = response?.config
      configModel = config && typeof config.model === 'string' ? config.model : null
      configProvider = config && typeof config.model_provider === 'string' ? config.model_provider : null
    } catch {
      configModel = null
      configProvider = null
    }
  })().finally(() => {
    startPromise = null
  })
  return startPromise
}

async function buildBootstrap(): Promise<BootstrapData> {
  if (startPromise) {
    await startPromise
  } else if (!serviceStarted) {
    await startCodexService()
  }
  const settings = await settingsStore.load()
  const providerCatalog = buildProviderCatalog(providers, profiles, settings, openAiModels)
  return {
    appVersion: app.getVersion(),
    platform: process.platform,
    defaultCwd,
    settings,
    status: { ...status },
    models,
    providers,
    defaultProviderId,
    configModel,
    configProvider,
    profileProvider,
    providerCatalog,
    profiles,
    currentProfileId
  }
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frameUrl = event.senderFrame?.url ?? ''
  if (rendererDevUrl && frameUrl.startsWith(rendererDevUrl)) {
    return true
  }
  try {
    const parsed = new URL(frameUrl)
    parsed.hash = ''
    parsed.search = ''
    return parsed.href === rendererFileUrl
  } catch {
    return false
  }
}

function assertTrusted(event: IpcMainInvokeEvent): void {
  if (!isTrustedSender(event)) {
    throw new Error('拒绝来自未知页面的请求')
  }
}

function normalizeCatalogEntry(value: unknown): PluginCatalogEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const item = value as Record<string, unknown>
  const marketplaceName = typeof item.marketplaceName === 'string' ? item.marketplaceName : 'unknown'
  const name = typeof item.name === 'string' ? item.name : ''
  const pluginId =
    typeof item.pluginId === 'string' && item.pluginId
      ? item.pluginId
      : name
        ? `${name}@${marketplaceName}`
        : ''
  if (!pluginId) {
    return null
  }
  const source =
    item.source && typeof item.source === 'object' && !Array.isArray(item.source)
      ? (item.source as Record<string, unknown>)
      : null
  const marketplaceSource =
    item.marketplaceSource && typeof item.marketplaceSource === 'object' && !Array.isArray(item.marketplaceSource)
      ? (item.marketplaceSource as Record<string, unknown>)
      : null
  const sourceType =
    typeof source?.source === 'string'
      ? source.source
      : typeof source?.type === 'string'
        ? source.type
        : 'unknown'
  const marketplaceSourceValue = marketplaceSource?.source
  let marketplacePath: string | null = null
  if (marketplaceSource?.sourceType === 'local' && typeof marketplaceSourceValue === 'string') {
    // The app-server expects the marketplace manifest file, not its root
    // directory. Bundled/runtime marketplaces keep it at
    // <root>/.agents/plugins/marketplace.json.
    const manifest = join(marketplaceSourceValue, '.agents', 'plugins', 'marketplace.json')
    marketplacePath = existsSync(manifest) ? manifest : marketplaceSourceValue
  }
  return {
    pluginId,
    name: name || pluginId.split('@')[0],
    marketplaceName,
    version: typeof item.version === 'string' ? item.version : null,
    installed: item.installed === true,
    enabled: item.enabled === true,
    installPolicy: typeof item.installPolicy === 'string' ? item.installPolicy : 'AVAILABLE',
    authPolicy: typeof item.authPolicy === 'string' ? item.authPolicy : 'ON_INSTALL',
    sourceType,
    sourcePath: typeof source?.path === 'string' ? source.path : null,
    marketplacePath
  }
}

function normalizePluginCatalog(raw: unknown): PluginCatalogResponse {
  const root = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const mapList = (value: unknown): PluginCatalogEntry[] => {
    if (!Array.isArray(value)) {
      return []
    }
    const result: PluginCatalogEntry[] = []
    for (const item of value) {
      const entry = normalizeCatalogEntry(item)
      if (entry) {
        result.push(entry)
      }
    }
    return result
  }
  return {
    installed: mapList(root.installed),
    available: mapList(root.available)
  }
}

async function loadPluginCatalog(force = false): Promise<PluginCatalogResponse> {
  if (!force && pluginCatalogCache && Date.now() - pluginCatalogCache.at < 20_000) {
    return pluginCatalogCache.data
  }
  if (!force && pluginCatalogFailure && Date.now() - pluginCatalogFailure.at < 30_000) {
    return { installed: [], available: [], error: pluginCatalogFailure.message }
  }
  const settings = await settingsStore.load()
  const resolved = await resolveCodexBinary(settings.codexBinary)
  if (!resolved) {
    return { installed: [], available: [], error: '未找到 Codex CLI，无法读取插件市场' }
  }
  try {
    const { stdout } = await execFileAsync(resolved.path, ['plugin', 'list', '--available', '--json'], {
      cwd: homedir(),
      env: process.env,
      timeout: 20_000,
      maxBuffer: 96 * 1024 * 1024,
      windowsHide: true
    })
    const start = stdout.indexOf('{')
    if (start < 0) {
      throw new Error('输出格式无法识别')
    }
    const data = normalizePluginCatalog(JSON.parse(stdout.slice(start)))
    pluginCatalogCache = { at: Date.now(), data }
    pluginCatalogFailure = null
    return data
  } catch (error) {
    const message = sanitizeDiagnostic(error instanceof Error ? error.message : String(error))
    const text = `插件市场加载失败：${message}；已回退到本地市场插件`
    pluginCatalogFailure = { at: Date.now(), message: text }
    return { installed: [], available: [], error: text }
  }
}

function execFileAsync(
  file: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number; windowsHide: boolean }
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        const detail = typeof stderr === 'string' && stderr.trim() ? stderr.trim().slice(0, 500) : ''
        rejectPromise(new Error(detail || error.message))
        return
      }
      resolvePromise({ stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

async function runCodexCli(args: string[], timeoutMs = 20_000): Promise<string> {
  const settings = await settingsStore.load()
  const resolved = await resolveCodexBinary(settings.codexBinary)
  if (!resolved) {
    throw new Error('未找到 Codex CLI')
  }
  const { stdout } = await execFileAsync(resolved.path, args, {
    cwd: homedir(),
    env: process.env,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  })
  return stdout
}

function firstExisting(paths: string[]): string | null {
  for (const candidate of paths) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

async function runCommand(
  command: string,
  args: string[],
  timeoutMs = 30_000
): Promise<string> {
  const { stdout } = await execFileAsync(command, args, {
    cwd: homedir(),
    env: process.env,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  })
  return stdout
}

async function extractFileText(rawPath: unknown): Promise<{
  name: string
  text: string
  truncated: boolean
}> {
  const filePath = typeof rawPath === 'string' ? rawPath.trim() : ''
  if (!filePath || !filePath.startsWith('/')) {
    throw new Error('文件路径无效')
  }
  const info = await stat(filePath)
  if (!info.isFile() || info.size > 20 * 1024 * 1024) {
    throw new Error('文件不存在或超过 20 MB')
  }
  const extension = extname(filePath).toLowerCase()
  let text = ''
  if (extension === '.pdf') {
    const pdftotext =
      firstExisting(['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext']) ?? 'pdftotext'
    text = await runCommand(pdftotext, ['-layout', filePath, '-'], 45_000)
  } else if (['.doc', '.docx', '.rtf', '.html', '.htm'].includes(extension)) {
    text = await runCommand('/usr/bin/textutil', ['-convert', 'txt', '-stdout', filePath])
  } else {
    const bytes = await readFile(filePath)
    if (bytes.includes(0)) {
      throw new Error('二进制文件无法作为文本附件，请改用图片附件或 @ 文件提及')
    }
    text = bytes.toString('utf8')
  }
  const truncated = text.length > 200_000
  return {
    name: basename(filePath),
    text: truncated ? text.slice(0, 200_000) : text,
    truncated
  }
}

async function loadMcpServers(): Promise<{ servers: Array<Record<string, unknown>> }> {
  const stdout = await runCodexCli(['mcp', 'list', '--json'])
  const start = stdout.indexOf('[')
  const parsed = JSON.parse(start >= 0 ? stdout.slice(start) : stdout) as unknown
  if (!Array.isArray(parsed)) {
    return { servers: [] }
  }
  const servers: Array<Record<string, unknown>> = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const item = entry as Record<string, unknown>
    const name = typeof item.name === 'string' ? item.name : ''
    if (!name) continue
    const transport =
      item.transport && typeof item.transport === 'object' && !Array.isArray(item.transport)
        ? (item.transport as Record<string, unknown>)
        : {}
    const rawEnv =
      transport.env && typeof transport.env === 'object' && !Array.isArray(transport.env)
        ? (transport.env as Record<string, unknown>)
        : {}
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawEnv)) {
      if (typeof value === 'string') env[key] = value
    }
    servers.push({
      name,
      enabled: item.enabled !== false,
      transportType: typeof transport.type === 'string' ? transport.type : 'unknown',
      command: typeof transport.command === 'string' ? transport.command : null,
      args: Array.isArray(transport.args)
        ? transport.args.filter((arg): arg is string => typeof arg === 'string')
        : [],
      url: typeof transport.url === 'string' ? transport.url : null,
      env
    })
  }
  return { servers }
}

async function addMcpServer(raw: unknown): Promise<void> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('MCP 配置无效')
  }
  const config = raw as Record<string, unknown>
  const name = typeof config.name === 'string' ? config.name.trim() : ''
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) {
    throw new Error('MCP 名称仅支持字母、数字、下划线、点和连字符')
  }
  const url = typeof config.url === 'string' ? config.url.trim() : ''
  const command = typeof config.command === 'string' ? config.command.trim() : ''
  if (!url && !command) {
    throw new Error('请填写 HTTP URL 或启动命令')
  }
  if (url && !/^https?:\/\//i.test(url)) {
    throw new Error('MCP URL 必须以 http:// 或 https:// 开头')
  }
  const args = Array.isArray(config.args)
    ? config.args.filter((arg): arg is string => typeof arg === 'string')
    : []
  const env: Record<string, string> = {}
  if (config.env && typeof config.env === 'object' && !Array.isArray(config.env)) {
    for (const [key, value] of Object.entries(config.env as Record<string, unknown>)) {
      if (key && typeof value === 'string') env[key] = value
    }
  }
  const cliArgs = ['mcp', 'add', name]
  for (const [key, value] of Object.entries(env)) {
    cliArgs.push('--env', `${key}=${value}`)
  }
  if (url) {
    cliArgs.push('--url', url)
  } else {
    cliArgs.push('--', command, ...args)
  }
  await runCodexCli(cliArgs, 30_000)
}

async function removeMcpServer(rawName: unknown): Promise<void> {
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) {
    throw new Error('MCP 名称无效')
  }
  await runCodexCli(['mcp', 'remove', name], 30_000)
}

function compareVersions(left: string, right: string): number {
  const parse = (value: string): number[] =>
    value
      .replace(/^v/, '')
      .split(/[.\-+]/)
      .map((part) => Number.parseInt(part, 10))
      .filter((part) => Number.isFinite(part))
  const a = parse(left)
  const b = parse(right)
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

async function checkForUpdates(): Promise<{
  hasUpdate: boolean
  currentVersion: string
  latestVersion: string
  notes: string | null
  url: string | null
}> {
  const settings = await settingsStore.load()
  const manifestUrl = settings.updateManifestUrl.trim()
  if (!manifestUrl) {
    throw new Error('未配置更新源 URL（设置 → 关于 ccli）')
  }
  const response = await fetch(manifestUrl, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) {
    throw new Error(`更新源返回 ${response.status}`)
  }
  const data = (await response.json()) as Record<string, unknown>
  const latestVersion = typeof data.version === 'string' ? data.version.trim() : ''
  if (!latestVersion) {
    throw new Error('更新源缺少 version 字段')
  }
  const currentVersion = app.getVersion()
  return {
    hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
    currentVersion,
    latestVersion,
    notes: typeof data.notes === 'string' ? data.notes : null,
    url: typeof data.url === 'string' ? data.url : null
  }
}

async function checkForUpdatesAndNotify(): Promise<void> {
  try {
    const result = await checkForUpdates()
    if (!result.hasUpdate) {
      await dialog.showMessageBox({
        type: 'info',
        title: '检查更新',
        message: '当前已是最新版本',
        detail: `当前版本 ${result.currentVersion}`
      })
      return
    }
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: '发现新版本',
      message: `最新版本 ${result.latestVersion}`,
      detail: result.notes ?? `当前版本 ${result.currentVersion}`,
      buttons: ['打开下载页', '稍后'],
      defaultId: 0,
      cancelId: 1
    })
    if (response === 0 && result.url) {
      void shell.openExternal(result.url)
    }
  } catch (error) {
    await dialog.showMessageBox({
      type: 'warning',
      title: '检查更新',
      message: '无法检查更新',
      detail: error instanceof Error ? error.message : String(error)
    })
  }
}

function sendUpdateProgress(progress: UpdateProgress): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send('ccli:update-progress', progress)
    }
  }
}

async function movePath(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
  } catch {
    await execFileAsync('/bin/mv', [from, to], {
      cwd: homedir(),
      env: process.env,
      timeout: 120_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    })
  }
}

async function downloadUpdate(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) })
  if (!response.ok) {
    throw new Error(`下载失败：HTTP ${response.status}`)
  }
  const total = Number(response.headers.get('content-length')) || 0
  if (total > 1024 * 1024 * 1024) {
    throw new Error('更新包超过 1 GB 上限')
  }
  if (!response.body) {
    throw new Error('更新包为空')
  }
  const dir = join(app.getPath('temp'), 'ccli-updates')
  await mkdir(dir, { recursive: true })
  const zipPath = join(dir, `ccli-update-${Date.now()}.zip`)
  let downloaded = 0
  const nodeStream = Readable.fromWeb(
    response.body as unknown as import('node:stream/web').ReadableStream
  )
  nodeStream.on('data', (chunk: Buffer) => {
    downloaded += chunk.length
    const percent = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0
    sendUpdateProgress({
      phase: 'download',
      percent,
      message: total > 0 ? `正在下载更新 ${percent}%` : '正在下载更新…'
    })
  })
  await pipeline(nodeStream, createWriteStream(zipPath))
  return zipPath
}

async function findAppBundle(root: string, depth = 0): Promise<string | null> {
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      return join(root, entry.name)
    }
  }
  if (depth >= 2) return null
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const found = await findAppBundle(join(root, entry.name), depth + 1)
    if (found) return found
  }
  return null
}

async function installUpdate(url: string): Promise<void> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('更新地址格式无效')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('更新地址必须是 http(s)')
  }
  sendUpdateProgress({ phase: 'download', percent: 0, message: '正在下载更新…' })
  const zipPath = await downloadUpdate(url)
  sendUpdateProgress({ phase: 'install', percent: 0, message: '正在解压更新…' })
  const extractDir = join(app.getPath('temp'), `ccli-update-extract-${Date.now()}`)
  await mkdir(extractDir, { recursive: true })
  await execFileAsync('/usr/bin/ditto', ['-x', '-k', zipPath, extractDir], {
    cwd: homedir(),
    env: process.env,
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  })
  const bundle = await findAppBundle(extractDir)
  if (!bundle) {
    throw new Error('更新包中找不到 ccli.app')
  }
  const target = '/Applications/ccli.app'
  const backup = `/tmp/ccli-app-backup-${Date.now()}.app`
  if (existsSync(target)) {
    await movePath(target, backup)
  }
  try {
    await execFileAsync('/usr/bin/ditto', [bundle, target], {
      cwd: homedir(),
      env: process.env,
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true
    })
    await execFileAsync(
      '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',
      ['-f', target],
      {
        cwd: homedir(),
        env: process.env,
        timeout: 30_000,
        maxBuffer: 1024 * 1024,
        windowsHide: true
      }
    )
  } catch (error) {
    if (existsSync(target)) {
      await movePath(target, `/tmp/ccli-app-failed-${Date.now()}.app`).catch(() => undefined)
    }
    if (existsSync(backup)) {
      await movePath(backup, target).catch(() => undefined)
    }
    throw error
  }
  sendUpdateProgress({ phase: 'restart', percent: 100, message: '更新完成，正在重启…' })
  setTimeout(() => {
    app.relaunch()
    app.exit(0)
  }, 600)
}

function registerIpcHandlers(): void {
  const bridge: Pick<
    CcliBridge,
    | 'bootstrap'
    | 'reconnect'
    | 'rpc'
    | 'respondServerRequest'
    | 'rejectServerRequest'
    | 'chooseDirectory'
    | 'chooseExecutable'
    | 'saveSettings'
    | 'openExternal'
    | 'copyText'
  > = {
    bootstrap: async () => buildBootstrap(),
    reconnect: async () => {
      await startCodexService()
      return buildBootstrap()
    },
    rpc: async <T = unknown>(method: AllowedRpcMethod, params?: unknown): Promise<T> => {
      if (!isValidAllowedMethod(method, ALLOWED_RPC_METHODS)) {
        throw new Error('不支持的 RPC 方法')
      }
      if (!client || status.state !== 'connected') {
        throw new Error(status.error || 'Codex 尚未连接')
      }
      const cleanParams = validateRpcCall(method, params)
      const timeoutMs =
        method === 'plugin/list' || method === 'plugin/search' ? 15_000 : undefined
      return client.request<T>(method, cleanParams, timeoutMs)
    },
    respondServerRequest: async (requestId: RpcId, result: unknown) => {
      if ((typeof requestId !== 'string' && typeof requestId !== 'number') || typeof result === 'undefined') {
        throw new Error('审批响应参数无效')
      }
      if (!client) {
        throw new Error('Codex 尚未连接')
      }
      client.respondServerRequest(requestId, result)
    },
    rejectServerRequest: async (requestId: RpcId, message: string) => {
      if ((typeof requestId !== 'string' && typeof requestId !== 'number') || typeof message !== 'string') {
        throw new Error('拒绝请求参数无效')
      }
      if (!client) {
        throw new Error('Codex 尚未连接')
      }
      client.rejectServerRequest(requestId, message.slice(0, 1000))
    },
    chooseDirectory: async (defaultPath?: string) => {
      const settings = await settingsStore.load()
      const initial = typeof defaultPath === 'string' && existsSync(defaultPath) ? defaultPath : settings.lastCwd
      const options: Electron.OpenDialogOptions = {
        title: '选择工作目录',
        defaultPath: initial,
        buttonLabel: '选择文件夹',
        properties: ['openDirectory', 'createDirectory']
      }
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    },
    chooseExecutable: async (defaultPath?: string) => {
      const settings = await settingsStore.load()
      const candidateDir =
        typeof defaultPath === 'string' && defaultPath ? dirname(defaultPath) : settings.codexBinary ? dirname(settings.codexBinary) : '/usr/local/bin'
      const options: Electron.OpenDialogOptions = {
        title: '选择 Codex CLI 可执行文件',
        defaultPath: existsSync(candidateDir) ? candidateDir : undefined,
        buttonLabel: '选择',
        properties: ['openFile', 'showHiddenFiles']
      }
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    },
    saveSettings: async (patch: Partial<AppSettings>) => {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error('设置格式无效')
      }
      const cleanPatch: Partial<AppSettings> = {}
      if ('codexBinary' in patch) cleanPatch.codexBinary = patch.codexBinary
      if ('lastCwd' in patch) cleanPatch.lastCwd = patch.lastCwd
      if ('profile' in patch) cleanPatch.profile = patch.profile
      if ('providerId' in patch) cleanPatch.providerId = patch.providerId
      if ('model' in patch) cleanPatch.model = patch.model
      if ('effort' in patch) cleanPatch.effort = patch.effort
      if ('modelOptions' in patch) cleanPatch.modelOptions = patch.modelOptions
      if ('providerBaseUrl' in patch) cleanPatch.providerBaseUrl = patch.providerBaseUrl
      if ('projects' in patch) cleanPatch.projects = patch.projects
      if ('archivedProjects' in patch) cleanPatch.archivedProjects = patch.archivedProjects
      if ('updateManifestUrl' in patch) cleanPatch.updateManifestUrl = patch.updateManifestUrl
      return settingsStore.save(cleanPatch)
    },
    openExternal: async (url: string) => {
      if (typeof url !== 'string' || url.length > 4096) {
        throw new Error('链接无效')
      }
      let parsed: URL
      try {
        parsed = new URL(url)
      } catch {
        throw new Error('链接格式无效')
      }
      if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol)) {
        throw new Error('仅允许打开 http、https 或 mailto 链接')
      }
      await shell.openExternal(parsed.href)
    },
    copyText: async (text: string) => {
      if (typeof text !== 'string') {
        throw new Error('复制内容无效')
      }
      if (Buffer.byteLength(text, 'utf8') > 4 * 1024 * 1024) {
        throw new Error('复制内容过长')
      }
      clipboard.writeText(text)
    }
  }

  ipcMain.handle('ccli:bootstrap', async (event) => {
    assertTrusted(event)
    return bridge.bootstrap()
  })
  ipcMain.handle('ccli:reconnect', async (event) => {
    assertTrusted(event)
    return bridge.reconnect()
  })
  ipcMain.handle('ccli:rpc', async (event, method: unknown, params: unknown) => {
    assertTrusted(event)
    if (!isValidAllowedMethod(method, ALLOWED_RPC_METHODS)) {
      throw new Error('不支持的 RPC 方法')
    }
    return bridge.rpc(method, params)
  })
  ipcMain.handle('ccli:plugin-catalog', async (event, force: unknown) => {
    assertTrusted(event)
    return loadPluginCatalog(force === true)
  })
  ipcMain.handle('ccli:mcp-list', async (event) => {
    assertTrusted(event)
    return loadMcpServers()
  })
  ipcMain.handle('ccli:mcp-add', async (event, config: unknown) => {
    assertTrusted(event)
    await addMcpServer(config)
  })
  ipcMain.handle('ccli:mcp-remove', async (event, name: unknown) => {
    assertTrusted(event)
    await removeMcpServer(name)
  })
  ipcMain.handle('ccli:extract-file-text', async (event, path: unknown) => {
    assertTrusted(event)
    return extractFileText(path)
  })
  ipcMain.handle('ccli:open-dsh', async (event, cwd: unknown) => {
    assertTrusted(event)
    const dshApp = '/Applications/DeepSeek Harness.app'
    if (!existsSync(dshApp)) return false
    const target =
      typeof cwd === 'string' && cwd.startsWith('/') && existsSync(cwd) ? cwd : homedir()
    await execFileAsync('/usr/bin/open', ['-a', 'DeepSeek Harness', target], {
      cwd: homedir(),
      env: process.env,
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    })
    return true
  })
  ipcMain.handle('ccli:check-update', async (event) => {
    assertTrusted(event)
    return checkForUpdates()
  })
  ipcMain.handle('ccli:install-update', async (event, url: unknown) => {
    assertTrusted(event)
    if (typeof url !== 'string' || !url.trim()) {
      throw new Error('更新地址无效')
    }
    await installUpdate(url.trim())
  })
  ipcMain.handle('ccli:respond-request', async (event, requestId: unknown, result: unknown) => {
    assertTrusted(event)
    if (typeof requestId !== 'string' && typeof requestId !== 'number') {
      throw new Error('请求 ID 无效')
    }
    await bridge.respondServerRequest(requestId, result)
  })
  ipcMain.handle('ccli:reject-request', async (event, requestId: unknown, message: unknown) => {
    assertTrusted(event)
    if (typeof requestId !== 'string' && typeof requestId !== 'number') {
      throw new Error('请求 ID 无效')
    }
    await bridge.rejectServerRequest(requestId, typeof message === 'string' ? message : '用户取消了该请求')
  })
  ipcMain.handle('ccli:choose-directory', async (event, defaultPath: unknown) => {
    assertTrusted(event)
    return bridge.chooseDirectory(typeof defaultPath === 'string' ? defaultPath : undefined)
  })
  ipcMain.handle('ccli:choose-executable', async (event, defaultPath: unknown) => {
    assertTrusted(event)
    return bridge.chooseExecutable(typeof defaultPath === 'string' ? defaultPath : undefined)
  })
  ipcMain.handle('ccli:choose-file', async (event, filters: unknown) => {
    assertTrusted(event)
    const safeFilters = Array.isArray(filters)
      ? filters
          .filter((entry) => entry && typeof entry === 'object')
          .map((entry) => {
            const item = entry as { name?: unknown; extensions?: unknown }
            return {
              name: typeof item.name === 'string' ? item.name.slice(0, 120) : '文件',
              extensions: Array.isArray(item.extensions)
                ? item.extensions
                    .filter((extension): extension is string => typeof extension === 'string')
                    .map((extension) => extension.replace(/^\./, '').slice(0, 16))
                    .slice(0, 20)
                : []
            }
          })
          .slice(0, 10)
      : []
    const options: Electron.OpenDialogOptions = {
      title: '选择文件',
      properties: ['openFile'],
      ...(safeFilters.length > 0 ? { filters: safeFilters } : {})
    }
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
  })
  ipcMain.handle('ccli:save-image-data', async (event, dataUrl: unknown, name: unknown) => {
    assertTrusted(event)
    if (typeof dataUrl !== 'string' || typeof name !== 'string') {
      throw new Error('图片数据无效')
    }
    const match = dataUrl.match(/^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/)
    if (!match) {
      throw new Error('仅支持 PNG / JPEG / GIF / WebP 图片')
    }
    const bytes = Buffer.from(match[2], 'base64')
    if (bytes.length === 0 || bytes.length > 20 * 1024 * 1024) {
      throw new Error('图片大小无效（上限 20 MB）')
    }
    const dir = join(app.getPath('temp'), 'ccli-attachments')
    await mkdir(dir, { recursive: true })
    const base = (name.replace(/\.(png|jpe?g|gif|webp)$/i, '').replace(/[^\w.\-]+/g, '_').slice(0, 80)) || 'image'
    const extension = match[1] === 'jpg' ? 'jpeg' : match[1]
    const filePath = join(dir, `${Date.now()}-${randomUUID().slice(0, 8)}-${base}.${extension}`)
    await writeFile(filePath, bytes)
    return { path: filePath, name: `${base}.${extension}` }
  })
  ipcMain.handle('ccli:save-settings', async (event, patch: unknown) => {
    assertTrusted(event)
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('设置格式无效')
    }
    return bridge.saveSettings(patch as Partial<AppSettings>)
  })
  ipcMain.handle('ccli:open-external', async (event, url: unknown) => {
    assertTrusted(event)
    await bridge.openExternal(typeof url === 'string' ? url : '')
  })
  ipcMain.handle('ccli:copy-text', async (event, text: unknown) => {
    assertTrusted(event)
    await bridge.copyText(typeof text === 'string' ? text : '')
  })
  ipcMain.handle('ccli:notify', async (event, title: unknown, body: unknown) => {
    assertTrusted(event)
    if (!Notification.isSupported()) return
    const notification = new Notification({
      title: typeof title === 'string' ? title.slice(0, 120) : 'ccli',
      body: typeof body === 'string' ? body.slice(0, 300) : ''
    })
    notification.show()
  })
}

function configureSessionSecurity(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
}

function attachWindowHandlers(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url)
      if (['https:', 'http:', 'mailto:'].includes(parsed.protocol)) {
        void shell.openExternal(parsed.href)
      }
    } catch {
      // Ignore malformed links.
    }
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) {
      event.preventDefault()
    }
  })
  window.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    webPreferences.contextIsolation = true
    webPreferences.nodeIntegration = false
    webPreferences.sandbox = true
    delete webPreferences.preload
    const src = typeof params.src === 'string' ? params.src : ''
    if (!/^(https?:|about:blank)/i.test(src)) {
      event.preventDefault()
    }
  })
  window.webContents.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = []
    if (params.isEditable) {
      template.push(
        { role: 'undo', enabled: params.editFlags.canUndo },
        { role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      )
    } else if (params.selectionText) {
      template.push({ role: 'copy' })
    }
    if (isDev && params.isEditable === false && !params.selectionText) {
      if (template.length > 0) template.push({ type: 'separator' })
      template.push({ label: '检查元素', click: () => window.webContents.inspectElement(params.x, params.y) })
    }
    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window })
    }
  })
}

function createWindow(): BrowserWindow {
  const icon = existsSync(iconFile) ? nativeImage.createFromPath(iconFile) : undefined
  const window = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 940,
    minHeight: 640,
    show: false,
    title: 'ccli',
    backgroundColor: '#f3f7fd',
    icon,
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 16, y: 16 }
        }
      : {}),
    webPreferences: {
      preload: preloadFile,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: true,
      spellcheck: true
    }
  })

  mainWindow = window
  attachWindowHandlers(window)
  window.once('ready-to-show', () => {
    window.show()
  })
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
  })
  window.on('focus', () => {
    mainWindow = window
  })

  if (rendererDevUrl) {
    void window.loadURL(rendererDevUrl)
  } else {
    void window.loadFile(rendererFile)
  }
  return window
}

function createTray(): void {
  if (tray || !existsSync(iconFile)) return
  const icon = nativeImage.createFromPath(iconFile).resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  tray.setToolTip('ccli')
  const show = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow()
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 ccli', click: show },
      { type: 'separator' },
      { label: '退出 ccli', role: 'quit' }
    ])
  )
  tray.on('click', show)
}

function buildApplicationMenu(): void {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
    return
  }
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'ccli-dsh',
      submenu: [
        { role: 'about' },
        { label: '检查更新…', click: () => void checkForUpdatesAndNotify() },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '窗口',
      submenu: [
        {
          label: '新建窗口',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => createWindow()
        },
        { type: 'separator' },
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { role: 'front', label: '前置全部窗口' }
      ]
    }
  ]
  if (isDev) {
    template.push({
      label: '开发',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' }
      ]
    })
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  void app.whenReady().then(() => {
    configureSessionSecurity()
    registerIpcHandlers()
    buildApplicationMenu()
    if (process.platform === 'darwin' && existsSync(iconFile)) {
      app.dock?.setIcon(iconFile)
    }
    createWindow()
    createTray()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow()
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('before-quit', (event) => {
    if (quitting) {
      return
    }
    if (client) {
      event.preventDefault()
      quitting = true
      const active = client
      client = null
      void active
        .stop()
        .catch(() => undefined)
        .finally(() => app.quit())
    } else {
      quitting = true
    }
  })
}
