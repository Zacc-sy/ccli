type UnknownRecord = Record<string, unknown>

export interface DecisionOption {
  value: string
  label: string
  tone: 'primary' | 'secondary' | 'danger'
}

export interface LegacyFileChangeView {
  path: string
  kind: 'add' | 'delete' | 'update' | 'unknown'
  diff: string
  movePath?: string | null
}

export interface SimpleFormField {
  key: string
  label: string
  description?: string
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum'
  required: boolean
  options?: Array<{ value: string; label: string }>
  defaultValue?: string | number | boolean
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  format?: string
}

export interface ParsedSimpleForm {
  ok: true
  fields: SimpleFormField[]
}

export interface ParsedSimpleFormError {
  ok: false
  reason: string
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function requestThreadId(request: { method: string; params: UnknownRecord }): string | null {
  if (typeof request.params.threadId === 'string') return request.params.threadId
  if (typeof request.params.conversationId === 'string') return request.params.conversationId
  return null
}

export function quoteShellArg(arg: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(arg)) return arg
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

export function getCommandText(params: UnknownRecord): string {
  if (typeof params.command === 'string') return params.command
  if (Array.isArray(params.command)) {
    return params.command.filter((part): part is string => typeof part === 'string').map(quoteShellArg).join(' ')
  }
  return ''
}

export function getDecisionOptions(params: UnknownRecord, legacy = false): DecisionOption[] {
  if (legacy) {
    return [
      { value: 'approved', label: '允许本次', tone: 'primary' },
      { value: 'approved_for_session', label: '本会话允许', tone: 'secondary' },
      { value: 'denied', label: '拒绝', tone: 'danger' },
      { value: 'abort', label: '取消任务', tone: 'danger' }
    ]
  }
  const raw = Array.isArray(params.availableDecisions) ? params.availableDecisions : null
  const allowed = raw
    ? raw.filter((entry): entry is string => typeof entry === 'string')
    : ['accept', 'acceptForSession', 'decline', 'cancel']
  const labels: Record<string, Omit<DecisionOption, 'value'>> = {
    accept: { label: '允许本次', tone: 'primary' },
    acceptForSession: { label: '本会话允许', tone: 'secondary' },
    decline: { label: '拒绝', tone: 'danger' },
    cancel: { label: '取消任务', tone: 'danger' }
  }
  const seen = new Set<string>()
  const result: DecisionOption[] = []
  for (const decision of allowed) {
    const meta = labels[decision]
    if (!meta || seen.has(decision)) continue
    seen.add(decision)
    result.push({ value: decision, ...meta })
  }
  return result
}

export function decisionResult(decision: string, legacy = false): Record<string, unknown> {
  if (legacy) {
    if (decision === 'denied') {
      return { decision: { denied: { rejection: '用户拒绝' } } }
    }
    return { decision }
  }
  return { decision }
}

export function getLegacyFileChanges(params: UnknownRecord): LegacyFileChangeView[] {
  if (!isRecord(params.fileChanges)) return []
  const views: LegacyFileChangeView[] = []
  for (const [path, raw] of Object.entries(params.fileChanges)) {
    if (!isRecord(raw)) {
      views.push({ path, kind: 'unknown', diff: '' })
      continue
    }
    if (raw.type === 'update') {
      views.push({
        path,
        kind: 'update',
        diff: stringValue(raw.unified_diff),
        movePath: typeof raw.move_path === 'string' ? raw.move_path : null
      })
    } else if (raw.type === 'add' || raw.type === 'delete') {
      const content = stringValue(raw.content)
      views.push({ path, kind: raw.type, diff: content })
    } else {
      views.push({ path, kind: 'unknown', diff: '' })
    }
  }
  return views
}

export function describeCommandActions(params: UnknownRecord): string[] {
  if (!Array.isArray(params.commandActions)) return []
  const parts: string[] = []
  for (const action of params.commandActions) {
    if (!isRecord(action)) continue
    if (typeof action.command === 'string') {
      parts.push(action.command)
    } else if (typeof action.path === 'string') {
      parts.push(`${stringValue(action.type, '文件')}: ${action.path}`)
    } else if (typeof action.query === 'string') {
      parts.push(`${stringValue(action.type, '查询')}: ${action.query}`)
    }
  }
  return parts
}

export function buildPermissionResult(params: UnknownRecord, scope: 'turn' | 'session' | 'decline'): Record<string, unknown> {
  if (scope === 'decline') {
    return { permissions: {}, scope: 'turn' }
  }
  const requested = isRecord(params.permissions) ? params.permissions : {}
  const permissions: UnknownRecord = {}
  if (requested.network !== undefined && requested.network !== null) permissions.network = requested.network
  if (requested.fileSystem !== undefined && requested.fileSystem !== null) permissions.fileSystem = requested.fileSystem
  return { permissions, scope }
}

function parseEnumOptions(rawProperties: UnknownRecord): Array<{ value: string; label: string }> | null {
  const rawEnum = rawProperties.enum
  const rawEnumNames = rawProperties.enumNames
  if (Array.isArray(rawEnum)) {
    const options = rawEnum
      .filter((value): value is string => typeof value === 'string')
      .map((value, index) => ({
        value,
        label: Array.isArray(rawEnumNames) && typeof rawEnumNames[index] === 'string'
          ? rawEnumNames[index]
          : value
      }))
    return options.length > 0 ? options : null
  }
  for (const key of ['oneOf', 'anyOf'] as const) {
    if (Array.isArray(rawProperties[key])) {
      const options: Array<{ value: string; label: string }> = []
      for (const entry of rawProperties[key] as unknown[]) {
        if (!isRecord(entry)) continue
        const entryEnum = entry.enum
        const enumValue = Array.isArray(entryEnum) && typeof entryEnum[0] === 'string' ? entryEnum[0] : null
        const value = typeof entry.const === 'string' ? entry.const : enumValue
        if (value === null) continue
        options.push({ value, label: typeof entry.title === 'string' ? entry.title : value })
      }
      if (options.length > 0) return options
    }
  }
  return null
}

export function parseElicitationSchema(schema: unknown): ParsedSimpleForm | ParsedSimpleFormError {
  if (!isRecord(schema)) {
    return { ok: false, reason: '表单定义不是对象' }
  }
  if (schema.type !== 'object' || !isRecord(schema.properties)) {
    return { ok: false, reason: '该交互不是受支持的简单表单' }
  }
  const entries = Object.entries(schema.properties)
  if (entries.length > 30) {
    return { ok: false, reason: '表单字段过多' }
  }
  const requiredSet = new Set(
    Array.isArray(schema.required) ? schema.required.filter((entry): entry is string => typeof entry === 'string') : []
  )
  const fields: SimpleFormField[] = []
  for (const [key, rawField] of entries) {
    if (!key || key.length > 100 || ['__proto__', 'prototype', 'constructor'].includes(key)) {
      return { ok: false, reason: '表单包含无效字段名' }
    }
    if (!isRecord(rawField)) {
      return { ok: false, reason: `字段 ${key} 定义无效` }
    }
    const label = stringValue(rawField.title, key)
    const description = typeof rawField.description === 'string' ? rawField.description : undefined
    const required = requiredSet.has(key)
    const base = { key, label, description, required }
    const enumOptions = parseEnumOptions(rawField)
    if (enumOptions) {
      fields.push({
        ...base,
        type: 'enum',
        options: enumOptions,
        ...(typeof rawField.default === 'string' ? { defaultValue: rawField.default } : {})
      })
      continue
    }
    if (rawField.type === 'string') {
      fields.push({
        ...base,
        type: 'string',
        ...(typeof rawField.default === 'string' ? { defaultValue: rawField.default } : {}),
        ...(numberValue(rawField.minLength) !== undefined ? { minLength: numberValue(rawField.minLength) } : {}),
        ...(numberValue(rawField.maxLength) !== undefined ? { maxLength: numberValue(rawField.maxLength) } : {}),
        ...(typeof rawField.format === 'string' ? { format: rawField.format } : {})
      })
      continue
    }
    if (rawField.type === 'number' || rawField.type === 'integer') {
      fields.push({
        ...base,
        type: rawField.type,
        ...(numberValue(rawField.default) !== undefined ? { defaultValue: numberValue(rawField.default) } : {}),
        ...(numberValue(rawField.minimum) !== undefined ? { min: numberValue(rawField.minimum) } : {}),
        ...(numberValue(rawField.maximum) !== undefined ? { max: numberValue(rawField.maximum) } : {})
      })
      continue
    }
    if (rawField.type === 'boolean') {
      fields.push({
        ...base,
        type: 'boolean',
        ...(typeof rawField.default === 'boolean' ? { defaultValue: rawField.default } : {})
      })
      continue
    }
    return { ok: false, reason: `字段 ${label} 使用了暂不支持的类型` }
  }
  return { ok: true, fields }
}

export function initialFormValues(fields: SimpleFormField[]): Record<string, string | boolean> {
  const values: Record<string, string | boolean> = {}
  for (const field of fields) {
    if (field.type === 'boolean') {
      values[field.key] = field.defaultValue === true
    } else if (field.defaultValue !== undefined) {
      values[field.key] = String(field.defaultValue)
    } else {
      values[field.key] = ''
    }
  }
  return values
}

export function validateFormValues(
  fields: SimpleFormField[],
  values: Record<string, string | boolean>
): { ok: true; content: UnknownRecord } | { ok: false; error: string } {
  const content: UnknownRecord = {}
  for (const field of fields) {
    const value = values[field.key]
    if (field.type === 'boolean') {
      const boolValue = value === true
      if (field.required || field.defaultValue !== undefined || boolValue) {
        content[field.key] = boolValue
      }
      continue
    }
    const text = typeof value === 'string' ? value : ''
    if (text.trim() === '') {
      if (field.required) {
        return { ok: false, error: `请填写「${field.label}」` }
      }
      continue
    }
    if (field.type === 'enum') {
      if (!field.options?.some((option) => option.value === text)) {
        return { ok: false, error: `「${field.label}」选项无效` }
      }
      content[field.key] = text
      continue
    }
    if (field.type === 'number' || field.type === 'integer') {
      const parsed = Number(text)
      if (!Number.isFinite(parsed)) {
        return { ok: false, error: `「${field.label}」必须是数字` }
      }
      if (field.type === 'integer' && !Number.isInteger(parsed)) {
        return { ok: false, error: `「${field.label}」必须是整数` }
      }
      if (field.min !== undefined && parsed < field.min) {
        return { ok: false, error: `「${field.label}」不能小于 ${field.min}` }
      }
      if (field.max !== undefined && parsed > field.max) {
        return { ok: false, error: `「${field.label}」不能大于 ${field.max}` }
      }
      content[field.key] = parsed
      continue
    }
    if (field.minLength !== undefined && text.length < field.minLength) {
      return { ok: false, error: `「${field.label}」至少需要 ${field.minLength} 个字符` }
    }
    if (field.maxLength !== undefined && text.length > field.maxLength) {
      return { ok: false, error: `「${field.label}」不能超过 ${field.maxLength} 个字符` }
    }
    if (field.format === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
      return { ok: false, error: `「${field.label}」邮箱格式无效` }
    }
    if (field.format === 'uri' || field.format === 'date' || field.format === 'date-time') {
      if (!text.trim()) return { ok: false, error: `「${field.label}」格式无效` }
    }
    content[field.key] = text
  }
  return { ok: true, content }
}
