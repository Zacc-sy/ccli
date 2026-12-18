import type { JsonValue } from './protocol'

export const SUPPORTED_SERVER_REQUEST_METHODS = [
  'item/commandExecution/requestApproval',
  'item/fileChange/requestApproval',
  'item/permissions/requestApproval',
  'item/tool/requestUserInput',
  'mcpServer/elicitation/request',
  'execCommandApproval',
  'applyPatchApproval'
] as const

export type SupportedServerRequestMethod = (typeof SUPPORTED_SERVER_REQUEST_METHODS)[number]
export type CommandApprovalDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel'
export type PermissionGrantChoice = 'decline' | 'turn' | 'session'

const DEFAULT_COMMAND_DECISIONS: CommandApprovalDecision[] = [
  'accept',
  'acceptForSession',
  'decline',
  'cancel'
]
const FILE_CHANGE_DECISIONS: CommandApprovalDecision[] = [
  'accept',
  'acceptForSession',
  'decline',
  'cancel'
]

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asRecord(value: unknown, label: string): JsonRecord {
  if (!isRecord(value)) {
    throw new Error(`${label} 格式无效`)
  }
  return value
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function assertJsonSize(value: unknown, maxBytes: number, label: string): void {
  let serialized: string
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw new Error(`${label} 无法序列化`)
  }
  if (serialized === undefined || Buffer.byteLength(serialized, 'utf8') > maxBytes) {
    throw new Error(`${label} 过大`)
  }
}

export function isSupportedServerRequest(method: string): method is SupportedServerRequestMethod {
  return (SUPPORTED_SERVER_REQUEST_METHODS as readonly string[]).includes(method)
}

export function getCommandAvailableDecisions(params: JsonRecord): CommandApprovalDecision[] {
  const available = params.availableDecisions
  if (!Array.isArray(available)) {
    return [...DEFAULT_COMMAND_DECISIONS]
  }
  return available.filter(
    (decision): decision is CommandApprovalDecision =>
      typeof decision === 'string' && DEFAULT_COMMAND_DECISIONS.includes(decision as CommandApprovalDecision)
  )
}

function normalizeSimpleDecision(
  params: JsonRecord,
  rawResult: unknown,
  allowed: readonly CommandApprovalDecision[],
  label: string
): { decision: CommandApprovalDecision } {
  const raw = asRecord(rawResult, label)
  const decision = raw.decision
  if (typeof decision !== 'string' || !allowed.includes(decision as CommandApprovalDecision)) {
    throw new Error(`${label} 不在服务端允许的选项中`)
  }
  return { decision: decision as CommandApprovalDecision }
}

function normalizeLegacyDecision(rawResult: unknown, label: string): JsonValue {
  const raw = asRecord(rawResult, label)
  const decision = raw.decision
  if (decision === 'approved' || decision === 'approved_for_session' || decision === 'abort') {
    return { decision }
  }
  if (isRecord(decision) && isRecord(decision.denied)) {
    const rejection = decision.denied.rejection
    if (typeof rejection !== 'string' || rejection.length > 2000) {
      throw new Error('拒绝原因格式无效')
    }
    return { decision: { denied: { rejection: rejection || '用户拒绝' } } }
  }
  throw new Error(`${label} 的选项无效`)
}

function requestedPermissions(params: JsonRecord): JsonRecord {
  const permissions = isRecord(params.permissions) ? params.permissions : {}
  return permissions
}

export function buildPermissionResponse(
  params: JsonRecord,
  choice: PermissionGrantChoice
): JsonValue {
  if (choice === 'decline') {
    return { permissions: {}, scope: 'turn' }
  }
  const requested = requestedPermissions(params)
  const granted: JsonRecord = {}
  if (requested.network !== undefined && requested.network !== null) {
    granted.network = cloneJson(requested.network)
  }
  if (requested.fileSystem !== undefined && requested.fileSystem !== null) {
    granted.fileSystem = cloneJson(requested.fileSystem)
  }
  return { permissions: granted as JsonValue, scope: choice }
}

function normalizePermissionResponse(params: JsonRecord, rawResult: unknown): JsonValue {
  const raw = asRecord(rawResult, '权限授权响应')
  const permissions = raw.permissions
  const scope = raw.scope
  if (!isRecord(permissions) || (scope !== 'turn' && scope !== 'session')) {
    throw new Error('权限授权响应格式无效')
  }

  const grantedInput = permissions
  const requested = requestedPermissions(params)
  const granted: JsonRecord = {}

  for (const key of Object.keys(grantedInput)) {
    if (key !== 'network' && key !== 'fileSystem') {
      throw new Error(`不支持的权限字段: ${key}`)
    }
  }
  if (grantedInput.network !== undefined && grantedInput.network !== null) {
    if (requested.network === undefined || requested.network === null) {
      throw new Error('不能授予未请求的网络权限')
    }
    granted.network = cloneJson(requested.network)
  }
  if (grantedInput.fileSystem !== undefined && grantedInput.fileSystem !== null) {
    if (requested.fileSystem === undefined || requested.fileSystem === null) {
      throw new Error('不能授予未请求的文件系统权限')
    }
    granted.fileSystem = cloneJson(requested.fileSystem)
  }

  const response: JsonRecord = {
    permissions: granted,
    scope: Object.keys(granted).length === 0 ? 'turn' : scope
  }
  if (typeof raw.strictAutoReview === 'boolean') {
    response.strictAutoReview = raw.strictAutoReview
  }
  return response as JsonValue
}

function normalizeUserInputResponse(params: JsonRecord, rawResult: unknown): JsonValue {
  const raw = asRecord(rawResult, '用户输入响应')
  const answers = asRecord(raw.answers, '用户输入答案')
  const questions = Array.isArray(params.questions) ? params.questions : []
  const allowedIds = new Set<string>()
  const normalizedAnswers: JsonRecord = {}

  for (const question of questions) {
    if (!isRecord(question) || typeof question.id !== 'string') {
      continue
    }
    const id = question.id
    allowedIds.add(id)
    const answer = answers[id]
    if (!isRecord(answer) || !Array.isArray(answer.answers)) {
      throw new Error(`问题 ${id} 缺少答案`)
    }
    if (answer.answers.length === 0 || answer.answers.length > 20) {
      throw new Error(`问题 ${id} 的答案数量无效`)
    }
    const values = answer.answers.map((entry) => {
      if (typeof entry !== 'string' || entry.length > 10_000) {
        throw new Error(`问题 ${id} 的答案格式无效`)
      }
      return entry
    })
    if (values.every((value) => value.trim().length === 0)) {
      throw new Error(`请回答问题 ${id}`)
    }
    normalizedAnswers[id] = { answers: values }
  }

  for (const key of Object.keys(answers)) {
    if (!allowedIds.has(key)) {
      throw new Error(`包含未知问题答案: ${key}`)
    }
  }
  if (allowedIds.size === 0) {
    throw new Error('该请求没有问题')
  }
  return { answers: normalizedAnswers } as JsonValue
}

function normalizeElicitationResponse(params: JsonRecord, rawResult: unknown): JsonValue {
  const raw = asRecord(rawResult, 'MCP 请求响应')
  const action = raw.action
  if (action !== 'accept' && action !== 'decline' && action !== 'cancel') {
    throw new Error('MCP 响应动作无效')
  }
  const mode = typeof params.mode === 'string' ? params.mode : ''
  if (mode === 'openai/userVerification' && action === 'accept') {
    throw new Error('当前客户端不支持自动接受用户验证请求')
  }

  let content: unknown = null
  if (action === 'accept' && (mode === 'form' || mode === 'openai/form' || mode === 'openaiForm')) {
    if (!isRecord(raw.content)) {
      throw new Error('表单响应必须是对象')
    }
    content = raw.content
  } else if (action === 'accept' && mode === 'url') {
    content = null
  } else if (action === 'accept') {
    throw new Error('不支持的 MCP 交互模式')
  }

  const meta = raw._meta === undefined ? null : raw._meta
  assertJsonSize(content, 256 * 1024, 'MCP 响应内容')
  assertJsonSize(meta, 64 * 1024, 'MCP 响应元数据')
  return { action, content: content as JsonValue, _meta: cloneJson(meta) as JsonValue }
}

export function normalizeServerRequestResponse(
  method: string,
  params: JsonRecord,
  rawResult: unknown
): JsonValue {
  assertJsonSize(rawResult, 512 * 1024, '审批响应')
  switch (method) {
    case 'item/commandExecution/requestApproval':
      return normalizeSimpleDecision(
        params,
        rawResult,
        getCommandAvailableDecisions(params),
        '命令审批选项'
      ) as JsonValue
    case 'item/fileChange/requestApproval':
      return normalizeSimpleDecision(params, rawResult, FILE_CHANGE_DECISIONS, '文件修改审批选项') as JsonValue
    case 'item/permissions/requestApproval':
      return normalizePermissionResponse(params, rawResult)
    case 'item/tool/requestUserInput':
      return normalizeUserInputResponse(params, rawResult)
    case 'mcpServer/elicitation/request':
      return normalizeElicitationResponse(params, rawResult)
    case 'execCommandApproval':
    case 'applyPatchApproval':
      return normalizeLegacyDecision(rawResult, '旧版审批选项')
    default:
      throw new Error(`不支持的服务器请求: ${method}`)
  }
}
