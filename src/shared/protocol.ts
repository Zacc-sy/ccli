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

export type AllowedRpcMethod =
  | 'model/list'
  | 'modelProvider/list'
  | 'config/read'
  | 'thread/list'
  | 'thread/start'
  | 'thread/resume'
  | 'thread/read'
  | 'thread/name/set'
  | 'thread/archive'
  | 'thread/delete'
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
  respondServerRequest(requestId: RpcId, result: unknown): Promise<void>
  rejectServerRequest(requestId: RpcId, message: string): Promise<void>
  chooseDirectory(defaultPath?: string): Promise<string | null>
  chooseExecutable(defaultPath?: string): Promise<string | null>
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  openExternal(url: string): Promise<void>
  copyText(text: string): Promise<void>
  onEvent(listener: (event: CodexBridgeEvent) => void): () => void
}

export const ALLOWED_RPC_METHODS: readonly AllowedRpcMethod[] = [
  'model/list',
  'modelProvider/list',
  'config/read',
  'thread/list',
  'thread/start',
  'thread/resume',
  'thread/read',
  'thread/name/set',
  'thread/archive',
  'thread/delete',
  'turn/start',
  'turn/interrupt',
  'turn/steer'
] as const

export const DEFAULT_CLIENT_INFO = {
  name: 'ccli-dsh',
  title: 'ccli-dsh',
  version: '0.1.0'
} as const
