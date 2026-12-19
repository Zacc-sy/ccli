export type RpcId = string | number

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue }

export interface CodexModel {
  id: string
  model: string
  displayName: string
  description: string
  hidden: boolean
  isDefault: boolean
  defaultReasoningEffort: string
  supportedReasoningEfforts: Array<{
    reasoningEffort: string
    description: string
  }>
}

export interface ModelProviderSummary {
  id: string
  name: string
  canEdit: boolean
  baseUrl: string | null
  settings: unknown
}

export interface ModelProviderListResponse {
  data: ModelProviderSummary[]
  defaultProviderId: string
  canChangeDefault: boolean
}

export interface ConfigReadResponse {
  config: {
    model?: string | null
    model_provider?: string | null
    [key: string]: unknown
  }
  origins?: unknown
  layers?: unknown
}

export type SandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'
export type ApprovalPolicy = 'untrusted' | 'on-request' | 'never'

export interface ThreadItem {
  id: string
  type: string
  [key: string]: unknown
}

export interface TurnError {
  message: string
  codexErrorInfo?: unknown
  additionalDetails?: string | null
}

export interface TurnSnapshot {
  id: string
  items: ThreadItem[]
  status: 'completed' | 'interrupted' | 'failed' | 'inProgress' | string
  error?: TurnError | null
  startedAt?: number | null
  completedAt?: number | null
  durationMs?: number | null
}

export interface ThreadSnapshot {
  id: string
  name?: string | null
  preview?: string
  cwd?: string
  model?: string | null
  modelProvider?: string | null
  reasoningEffort?: string | null
  updatedAt?: number
  createdAt?: number
  source?: string
  status?: unknown
  turns?: TurnSnapshot[]
}

export interface ThreadSummary {
  id: string
  name?: string | null
  preview?: string
  cwd?: string
  model?: string | null
  reasoningEffort?: string | null
  updatedAt?: number
  createdAt?: number
  source?: string
  status?: unknown
  section?: ThreadSectionInfo | null
}

export interface ThreadSectionInfo {
  id: string
  name: string
}

export interface UpdateCheckResult {
  hasUpdate: boolean
  currentVersion: string
  latestVersion: string
  notes: string | null
  url: string | null
}

export interface UpdateProgress {
  phase: 'download' | 'install' | 'restart'
  percent: number
  message: string
}

export interface TokenUsageBreakdown {
  totalTokens: number
  inputTokens: number
  cachedInputTokens: number
  cacheWriteInputTokens: number
  outputTokens: number
  reasoningOutputTokens: number
}

export interface ThreadTokenUsage {
  total: TokenUsageBreakdown
  last: TokenUsageBreakdown
  modelContextWindow: number | null
}

export interface ServerRequest {
  id: RpcId
  method: string
  params: Record<string, unknown>
}

export interface CodexNotification {
  method: string
  params: Record<string, unknown>
}

export interface CodexStatus {
  state: 'starting' | 'connected' | 'disconnected' | 'error'
  error?: string
  binaryPath?: string
  version?: string
  userAgent?: string
  codexHome?: string
}

export interface AppSettings {
  codexBinary: string
  lastCwd: string
  profile: string
  providerId: string
  model: string
  effort: string
  modelOptions: Record<string, string[]>
  providerBaseUrl: Record<string, string>
  projects: string[]
  archivedProjects: string[]
  updateManifestUrl: string
}

export interface CodexProfileInfo {
  id: string
  name: string
  filePath: string
  active: boolean
  model: string | null
  modelProvider: string | null
  reasoningEffort: string | null
  contextWindow: number | null
  catalogJson: string | null
  providers: Array<{
    id: string
    name: string | null
    baseUrl: string | null
    envKey: string | null
    wireApi: string | null
  }>
}

export type PluginAvailability = 'AVAILABLE' | 'DISABLED_BY_ADMIN'
export type PluginInstallPolicy = 'NOT_AVAILABLE' | 'AVAILABLE' | 'INSTALLED_BY_DEFAULT'
export type PluginAuthPolicy = 'ON_INSTALL' | 'ON_USE'

export interface PluginSummary {
  id: string
  remotePluginId: string | null
  version: string | null
  localVersion: string | null
  name: string
  shareContext: unknown | null
  source: Record<string, unknown>
  installed: boolean
  installedAt: number | null
  enabled: boolean
  installPolicy: PluginInstallPolicy
  installPolicySource: string | null
  mustShowInstallationInterstitial: boolean | null
  authPolicy: PluginAuthPolicy
  availability: PluginAvailability
  disabledReason?: string | null
  [key: string]: unknown
}

export interface PluginMarketplaceEntry {
  name: string
  path: string | null
  interface: { displayName: string | null } | null
  plugins: PluginSummary[]
}

export interface PluginMarketplaceLoadError {
  marketplaceName?: string
  message?: string
  [key: string]: unknown
}

export interface PluginListResponse {
  marketplaces: PluginMarketplaceEntry[]
  marketplaceLoadErrors: PluginMarketplaceLoadError[]
  featuredPluginIds: string[]
}

export interface PluginSearchResult {
  plugin: PluginSummary
  marketplaceName: string
  marketplacePath: string | null
}

export interface PluginSearchResponse {
  data: PluginSearchResult[]
  nextCursor: string | null
}

export interface PluginCatalogEntry {
  pluginId: string
  name: string
  marketplaceName: string
  version: string | null
  installed: boolean
  enabled: boolean
  installPolicy: string
  authPolicy: string
  sourceType: string
  sourcePath: string | null
  marketplacePath: string | null
}

export interface PluginCatalogResponse {
  installed: PluginCatalogEntry[]
  available: PluginCatalogEntry[]
  error?: string
}

export interface PluginInstallResponse {
  authPolicy: string
  appsNeedingAuth: Array<{
    id: string
    name: string
    description?: string | null
    category?: string | null
    installUrl?: string | null
  }>
}

export interface McpServerConfig {
  name: string
  enabled: boolean
  transportType: string
  command: string | null
  args: string[]
  url: string | null
  env: Record<string, string>
}

export interface McpServerListResponse {
  servers: McpServerConfig[]
}

export interface McpServerAddInput {
  name: string
  url?: string
  command?: string
  args?: string[]
  env?: Record<string, string>
}

export interface PluginDetail {
  marketplaceName: string
  marketplacePath: string | null
  summary: PluginSummary
  shareUrl: string | null
  description: string | null
  skills: Array<{
    name: string
    description: string
    shortDescription: string | null
    path: string | null
    enabled: boolean
  }>
  onboardingSkill: unknown | null
  hooks: Array<{ key: string; eventName: string }>
  apps: Array<{
    id: string
    name: string
    description: string | null
    installUrl: string | null
    category: string | null
  }>
  appTemplates: unknown[]
  mcpServers: string[]
  scheduledTasks: unknown[] | null
}

export interface PluginReadResponse {
  plugin: PluginDetail
}

export interface SkillMetadata {
  name: string
  description: string
  shortDescription?: string
  path: string
  scope: string
  enabled: boolean
  pluginId: string | null
  [key: string]: unknown
}

export interface SkillsListEntry {
  cwd: string
  skills: SkillMetadata[]
  errors: Array<{ path?: string; message?: string; [key: string]: unknown }>
}

export interface SkillsListResponse {
  data: SkillsListEntry[]
}

export interface SkillErrorInfo {
  path?: string
  message?: string
  [key: string]: unknown
}

export interface HookMetadata {
  key: string
  eventName: string
  matcher: string | null
  timeoutSec: number
  statusMessage: string | null
  sourcePath: string
  pluginId: string | null
  enabled: boolean
  isManaged: boolean
  handlerType: string
  command?: string
  server?: string
  tool?: string
  [key: string]: unknown
}

export interface HooksListEntry {
  cwd: string
  hooks: HookMetadata[]
  warnings: string[]
  errors: Array<{ path?: string; message?: string; [key: string]: unknown }>
}

export interface HooksListResponse {
  data: HooksListEntry[]
}

export interface McpServerStatus {
  name: string
  runtimeStatus: string | null
  pluginId: string | null
  httpOrigin: string | null
  httpUrl?: string | null
  serverInfo: { name?: string; version?: string; [key: string]: unknown } | null
  tools: Record<string, unknown>
  resources?: unknown[]
  resourceTemplates?: unknown[]
  authStatus?: string
  [key: string]: unknown
}

export interface McpServerStatusListResponse {
  data: McpServerStatus[]
  nextCursor: string | null
}

export interface MarketplaceAddResponse {
  marketplaceName: string
  installedRoot: string
  alreadyAdded: boolean
}

export interface CommandExecResponse {
  exitCode: number
  stdout: string
  stderr: string
}

export interface FsReadDirectoryEntry {
  fileName: string
  isDirectory: boolean
  isFile: boolean
}

export interface FsReadDirectoryResponse {
  entries: FsReadDirectoryEntry[]
}

export interface FsReadFileResponse {
  dataBase64: string
}

export interface FsWriteFileResponse {}

export interface FsGetMetadataResponse {
  isDirectory: boolean
  isFile: boolean
  isSymlink: boolean
  createdAtMs: number
  modifiedAtMs: number
  sizeBytes: number
}

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface ModelConfigPatch {
  providerId: string
  model: string
  effort: string
  modelOptions: Record<string, string[]>
  providerBaseUrl: Record<string, string>
}

export interface BootstrapData {
  appVersion: string
  platform: string
  defaultCwd: string
  settings: AppSettings
  status: CodexStatus
  models: CodexModel[]
  providers: ModelProviderSummary[]
  defaultProviderId: string
  configModel: string | null
  configProvider: string | null
  profileProvider: string | null
  providerCatalog: Record<string, CodexModel[]>
  profiles: CodexProfileInfo[]
  currentProfileId: string
}

export interface ThreadListResponse {
  data: ThreadSummary[]
  nextCursor?: string | null
  backwardsCursor?: string | null
  readStates?: unknown
}

export interface ThreadTurnsListResponse {
  data: TurnSnapshot[]
  nextCursor?: string | null
  backwardsCursor?: string | null
  itemsRevision?: string | null
}

export interface ThreadItemsListResponse {
  data: Array<{ item: ThreadItem; turnId: string }>
  nextCursor?: string | null
  backwardsCursor?: string | null
}

export interface TurnStartResponse {
  turn: { id: string; [key: string]: unknown }
}

export interface ThreadResumeResponse {
  thread: ThreadSnapshot
  model?: string | null
  modelProvider?: string | null
  cwd?: string
  approvalPolicy?: ApprovalPolicy | string | Record<string, unknown>
  sandbox?: unknown
  reasoningEffort?: string | null
}

export interface ThreadGoalInfo {
  objective: string
  status: string
  tokensUsed: number
  tokenBudget?: number | null
}

export type AllowedRpcMethod =
  | 'model/list'
  | 'modelProvider/list'
  | 'config/read'
  | 'config/mcpServer/reload'
  | 'thread/list'
  | 'thread/start'
  | 'thread/resume'
  | 'thread/fork'
  | 'thread/read'
  | 'thread/turns/list'
  | 'thread/items/list'
  | 'thread/name/set'
  | 'thread/archive'
  | 'thread/unarchive'
  | 'thread/compact/start'
  | 'thread/goal/get'
  | 'thread/goal/set'
  | 'thread/goal/clear'
  | 'thread/revert'
  | 'review/start'
  | 'thread/delete'
  | 'plugin/list'
  | 'plugin/installed'
  | 'plugin/read'
  | 'plugin/search'
  | 'plugin/install'
  | 'plugin/uninstall'
  | 'plugin/reconcile'
  | 'marketplace/add'
  | 'marketplace/remove'
  | 'marketplace/upgrade'
  | 'skills/list'
  | 'skills/config/write'
  | 'skills/extraRoots/set'
  | 'hooks/list'
  | 'mcpServerStatus/list'
  | 'command/exec'
  | 'command/exec/write'
  | 'command/exec/resize'
  | 'command/exec/terminate'
  | 'fs/readDirectory'
  | 'fs/readFile'
  | 'fs/writeFile'
  | 'fs/getMetadata'
  | 'fs/createDirectory'
  | 'turn/start'
  | 'turn/interrupt'
  | 'turn/steer'

export type CodexBridgeEvent =
  | { type: 'status'; status: CodexStatus }
  | { type: 'notification'; notification: CodexNotification }
  | { type: 'server-request'; request: ServerRequest }
  | { type: 'server-request-resolved'; requestId: RpcId }
  | { type: 'server-requests-cleared' }

export interface CcliBridge {
  bootstrap(): Promise<BootstrapData>
  reconnect(): Promise<BootstrapData>
  rpc<T = unknown>(method: AllowedRpcMethod, params?: unknown): Promise<T>
  listPluginCatalog(force?: boolean): Promise<PluginCatalogResponse>
  listMcpServers(): Promise<McpServerListResponse>
  addMcpServer(config: McpServerAddInput): Promise<void>
  removeMcpServer(name: string): Promise<void>
  respondServerRequest(requestId: RpcId, result: unknown): Promise<void>
  rejectServerRequest(requestId: RpcId, message: string): Promise<void>
  chooseDirectory(defaultPath?: string): Promise<string | null>
  chooseExecutable(defaultPath?: string): Promise<string | null>
  chooseFile(filters?: FileFilter[]): Promise<string | null>
  saveImageData(dataUrl: string, name: string): Promise<{ path: string; name: string }>
  extractFileText(path: string): Promise<{ name: string; text: string; truncated: boolean }>
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  openExternal(url: string): Promise<void>
  copyText(text: string): Promise<void>
  notify(title: string, body: string): Promise<void>
  openDsh(cwd: string): Promise<boolean>
  checkUpdate(): Promise<UpdateCheckResult>
  installUpdate(url: string): Promise<void>
  onUpdateProgress(listener: (progress: UpdateProgress) => void): () => void
  onEvent(listener: (event: CodexBridgeEvent) => void): () => void
}

export const ALLOWED_RPC_METHODS: readonly AllowedRpcMethod[] = [
  'model/list',
  'modelProvider/list',
  'config/read',
  'config/mcpServer/reload',
  'thread/list',
  'thread/start',
  'thread/resume',
  'thread/fork',
  'thread/read',
  'thread/turns/list',
  'thread/items/list',
  'thread/name/set',
  'thread/archive',
  'thread/unarchive',
  'thread/compact/start',
  'thread/goal/get',
  'thread/goal/set',
  'thread/goal/clear',
  'thread/revert',
  'review/start',
  'thread/delete',
  'plugin/list',
  'plugin/installed',
  'plugin/read',
  'plugin/search',
  'plugin/install',
  'plugin/uninstall',
  'plugin/reconcile',
  'marketplace/add',
  'marketplace/remove',
  'marketplace/upgrade',
  'skills/list',
  'skills/config/write',
  'skills/extraRoots/set',
  'hooks/list',
  'mcpServerStatus/list',
  'command/exec',
  'command/exec/write',
  'command/exec/resize',
  'command/exec/terminate',
  'fs/readDirectory',
  'fs/readFile',
  'fs/writeFile',
  'fs/getMetadata',
  'fs/createDirectory',
  'turn/start',
  'turn/interrupt',
  'turn/steer'
] as const

export const DEFAULT_CLIENT_INFO = {
  name: 'ccli-dsh',
  title: 'ccli-dsh',
  version: '0.1.0'
} as const
