import type {
  CodexNotification,
  SandboxMode,
  ThreadItem,
  ThreadResumeResponse,
  ThreadSnapshot,
  ThreadTokenUsage,
  ThreadSummary,
  TurnError,
  TurnSnapshot
} from '@shared/protocol'
import { isReplyLanguageInstruction } from './language'
import { approvalPolicyToMode, sandboxPolicyToMode } from '@shared/policy'

export interface UiItemState extends ThreadItem {
  _streaming?: boolean
  _local?: boolean
}

export interface UiPlanStep {
  step: string
  status: string
}

export interface UiNotice {
  id: string
  level: 'error' | 'warning'
  message: string
  turnId?: string
  willRetry?: boolean
}

export interface UiTurnState extends Omit<TurnSnapshot, 'items'> {
  items: UiItemState[]
  plan?: UiPlanStep[]
  planExplanation?: string | null
  diff?: string
}

export interface UiThreadState {
  id: string
  title: string | null
  preview: string
  cwd: string
  model: string | null
  modelProvider?: string | null
  reasoningEffort?: string | null
  approvalPolicy?: string
  sandboxMode?: SandboxMode
  status?: unknown
  updatedAt: number
  createdAt: number
  turns: UiTurnState[]
  activeTurnId: string | null
  tokenUsage: ThreadTokenUsage | null
  notices: UiNotice[]
  loaded: boolean
}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function normalizeTimestampMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return Date.now()
  }
  return value > 1e12 ? value : value * 1000
}

export function textFromUserContent(content: unknown): string {
  if (!Array.isArray(content)) {
    return ''
  }
  const parts: string[] = []
  for (const entry of content) {
    if (!isRecord(entry)) {
      continue
    }
    switch (entry.type) {
      case 'text':
        if (
          typeof entry.text === 'string' &&
          !isReplyLanguageInstruction(entry.text)
        ) {
          parts.push(entry.text)
        }
        break
      case 'mention':
      case 'skill':
        if (typeof entry.name === 'string') parts.push(`@${entry.name}`)
        break
      case 'image':
      case 'localImage':
        parts.push('[图片]')
        break
      case 'audio':
      case 'localAudio':
        parts.push('[音频]')
        break
      default:
        break
    }
  }
  return parts.join(' ').trim()
}

export function previewFromUserItem(item: ThreadItem): string {
  if (item.type !== 'userMessage') {
    return ''
  }
  return textFromUserContent(item.content).replace(/\s+/g, ' ').trim().slice(0, 160)
}

export function getThreadTitle(thread: {
  title?: string | null
  name?: string | null
  preview?: string
  turns?: Array<{ items?: ThreadItem[] }>
}): string {
  const explicit = thread.title ?? thread.name
  if (explicit && explicit.trim()) {
    return explicit.trim()
  }
  const preview = thread.preview?.replace(/\s+/g, ' ').trim()
  if (preview) {
    return preview.slice(0, 80)
  }
  for (const turn of thread.turns ?? []) {
    for (const item of turn.items ?? []) {
      if (item.type === 'userMessage') {
        const text = previewFromUserItem(item)
        if (text) return text.slice(0, 80)
      }
    }
  }
  return '新会话'
}

function cloneItem(raw: ThreadItem): UiItemState {
  const item: UiItemState = { ...raw, _streaming: false }
  if (raw.type === 'reasoning') {
    item.summary = Array.isArray(raw.summary) ? [...(raw.summary as string[])] : []
    item.content = Array.isArray(raw.content) ? [...(raw.content as string[])] : []
  }
  return item
}

export function normalizeTurn(raw: TurnSnapshot): UiTurnState {
  const items = Array.isArray(raw.items) ? raw.items.map(cloneItem) : []
  return {
    ...raw,
    items,
    error: raw.error ?? null,
    status: raw.status || 'inProgress'
  }
}

export function normalizeResumeResponse(response: ThreadResumeResponse): UiThreadState {
  return normalizeThreadResponse(response)
}

export function normalizeThreadResponse(response: ThreadResumeResponse): UiThreadState {
  const thread = response.thread
  return normalizeThreadSnapshot(thread, {
    model: response.model ?? thread.model ?? null,
    modelProvider: response.modelProvider ?? thread.modelProvider ?? null,
    reasoningEffort:
      response.reasoningEffort ?? thread.reasoningEffort ?? undefined,
    approvalPolicy: approvalPolicyToMode(response.approvalPolicy),
    sandboxMode: response.sandbox !== undefined ? sandboxPolicyToMode(response.sandbox) : undefined,
    loaded: true
  })
}

export function normalizeThreadSnapshot(
  thread: ThreadSnapshot,
  extras: Partial<Pick<UiThreadState, 'model' | 'modelProvider' | 'reasoningEffort' | 'approvalPolicy' | 'sandboxMode' | 'loaded'>> = {}
): UiThreadState {
  const turns = Array.isArray(thread.turns) ? thread.turns.map(normalizeTurn) : []
  const active = [...turns].reverse().find((turn) => turn.status === 'inProgress')
  return {
    id: thread.id,
    title: thread.name ?? null,
    preview: thread.preview ?? '',
    cwd: thread.cwd ?? '',
    model: extras.model ?? thread.model ?? null,
    modelProvider: extras.modelProvider ?? thread.modelProvider ?? null,
    reasoningEffort: extras.reasoningEffort ?? thread.reasoningEffort ?? null,
    approvalPolicy: extras.approvalPolicy,
    sandboxMode: extras.sandboxMode,
    status: thread.status,
    updatedAt: normalizeTimestampMs(thread.updatedAt),
    createdAt: normalizeTimestampMs(thread.createdAt),
    turns,
    activeTurnId: active?.id ?? null,
    tokenUsage: null,
    notices: [],
    loaded: extras.loaded ?? true
  }
}

export function createEmptyThreadState(
  id: string,
  cwd: string,
  model: string | null = null,
  modelProvider: string | null = null
): UiThreadState {
  const now = Date.now()
  return {
    id,
    title: null,
    preview: '',
    cwd,
    model,
    modelProvider,
    updatedAt: now,
    createdAt: now,
    turns: [],
    activeTurnId: null,
    tokenUsage: null,
    notices: [],
    loaded: true
  }
}

function ensureTurn(turns: UiTurnState[], turnId: string, create = true): { turns: UiTurnState[]; index: number } {
  const existingIndex = turns.findIndex((turn) => turn.id === turnId)
  if (existingIndex >= 0) {
    return { turns, index: existingIndex }
  }
  if (!create) {
    return { turns, index: -1 }
  }
  const nextTurn: UiTurnState = {
    id: turnId,
    items: [],
    status: 'inProgress',
    error: null
  }
  return { turns: [...turns, nextTurn], index: turns.length }
}

function updateTurn(
  state: UiThreadState,
  turnId: string,
  updater: (turn: UiTurnState) => UiTurnState,
  create = true
): UiThreadState {
  const ensured = ensureTurn(state.turns, turnId, create)
  if (ensured.index < 0) {
    return state
  }
  const current = ensured.turns[ensured.index]
  const updated = updater(current)
  const turns = [...ensured.turns]
  turns[ensured.index] = updated
  return { ...state, turns, updatedAt: Date.now() }
}

function mergeItem(existing: UiItemState | undefined, incoming: UiItemState): UiItemState {
  if (!existing) {
    return { ...incoming }
  }
  const merged: UiItemState = { ...existing, ...incoming }
  if (incoming._local !== true) {
    delete merged._local
  }
  if (incoming.type === 'agentMessage') {
    const incomingText = typeof incoming.text === 'string' ? incoming.text : ''
    const existingText = typeof existing.text === 'string' ? existing.text : ''
    merged.text = incomingText.length > 0 ? incomingText : existingText
  }
  if (incoming.type === 'plan') {
    const incomingText = typeof incoming.text === 'string' ? incoming.text : ''
    const existingText = typeof existing.text === 'string' ? existing.text : ''
    merged.text = incomingText.length > 0 ? incomingText : existingText
  }
  if (incoming.type === 'commandExecution') {
    if (incoming.aggregatedOutput === null || incoming.aggregatedOutput === undefined) {
      merged.aggregatedOutput = existing.aggregatedOutput ?? null
    }
  }
  if (incoming.type === 'reasoning') {
    const incomingSummary = Array.isArray(incoming.summary) ? incoming.summary : []
    const existingSummary = Array.isArray(existing.summary) ? existing.summary : []
    merged.summary = incomingSummary.some((part) => part.length > 0) ? incomingSummary : existingSummary
    const incomingContent = Array.isArray(incoming.content) ? incoming.content : []
    const existingContent = Array.isArray(existing.content) ? existing.content : []
    merged.content = incomingContent.some((part) => part.length > 0) ? incomingContent : existingContent
  }
  if (incoming.type === 'fileChange' && Array.isArray(incoming.changes) && incoming.changes.length === 0) {
    merged.changes = existing.changes ?? []
  }
  return merged
}

function upsertItemInTurn(turn: UiTurnState, incoming: UiItemState, complete: boolean): UiTurnState {
  const item: UiItemState = {
    ...incoming,
    _streaming: !complete,
    ...(complete ? { completedAtMs: typeof incoming.completedAtMs === 'number' ? incoming.completedAtMs : Date.now() } : {})
  }
  const items = [...turn.items]

  let targetIndex = items.findIndex((entry) => entry.id === item.id)
  if (targetIndex < 0 && item.type === 'userMessage') {
    const incomingText = textFromUserContent(item.content)
    const incomingClientId = typeof item.clientId === 'string' ? item.clientId : null
    targetIndex = items.findIndex((entry) => {
      if (entry.type !== 'userMessage' || !entry._local) return false
      if (incomingClientId && entry.clientId === incomingClientId) return true
      return textFromUserContent(entry.content) === incomingText
    })
  }

  if (targetIndex >= 0) {
    items[targetIndex] = mergeItem(items[targetIndex], item)
  } else {
    items.push(item)
  }
  return { ...turn, items }
}

function updateItem(
  turn: UiTurnState,
  itemId: string,
  createItem: () => UiItemState,
  updater: (item: UiItemState) => UiItemState
): UiTurnState {
  const items = [...turn.items]
  const index = items.findIndex((item) => item.id === itemId)
  if (index < 0) {
    const created = updater({ ...createItem(), _streaming: true })
    items.push(created)
  } else {
    items[index] = updater({ ...items[index], _streaming: true })
  }
  return { ...turn, items }
}

function ensureStringPart(array: unknown, index: number): string[] {
  const next = Array.isArray(array) ? [...(array as string[])] : []
  while (next.length <= index) {
    next.push('')
  }
  return next
}

function appendNotice(state: UiThreadState, notice: Omit<UiNotice, 'id'>): UiThreadState {
  const id = `notice:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
  return { ...state, notices: [...state.notices, { ...notice, id }].slice(-30) }
}

function normalizeServerItem(raw: unknown): UiItemState | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.type !== 'string') {
    return null
  }
  return cloneItem(raw as ThreadItem)
}

function mergeServerTurn(state: UiThreadState, rawTurn: unknown, active: boolean): UiThreadState {
  if (!isRecord(rawTurn) || typeof rawTurn.id !== 'string') {
    return state
  }
  const turnId = rawTurn.id
  const rawItems = Array.isArray(rawTurn.items) ? rawTurn.items : []
  const canonicalItems = rawItems.map(normalizeServerItem).filter((item): item is UiItemState => Boolean(item))

  return updateTurn(state, turnId, (existing) => {
    let mergedItems: UiItemState[]
    if (canonicalItems.length === 0) {
      mergedItems = existing.items.map((item) => ({ ...item, _streaming: active ? item._streaming : false }))
    } else {
      const existingById = new Map(existing.items.map((item) => [item.id, item]))
      const matchedLocal = new Set<string>()
      const canonical = canonicalItems.map((item) => {
        const prior = existingById.get(item.id)
        if (prior) {
          return mergeItem(prior, { ...item, _streaming: active })
        }
        if (item.type === 'userMessage') {
          const text = textFromUserContent(item.content)
          const clientId = typeof item.clientId === 'string' ? item.clientId : null
          const local = existing.items.find((candidate) => {
            if (candidate.type !== 'userMessage' || !candidate._local) return false
            if (clientId && candidate.clientId === clientId) return true
            return textFromUserContent(candidate.content) === text
          })
          if (local) {
            matchedLocal.add(local.id)
            return mergeItem(local, { ...item, _streaming: false })
          }
        }
        return { ...item, _streaming: active }
      })
      const unmatchedLocal = existing.items.filter((item) => item._local && !matchedLocal.has(item.id) && !canonical.some((c) => c.id === item.id))
      mergedItems = [...canonical, ...unmatchedLocal.map((item) => ({ ...item, _streaming: active }))]
    }
    return {
      ...existing,
      id: turnId,
      items: mergedItems,
      status: asString(rawTurn.status, active ? 'inProgress' : existing.status),
      error: isRecord(rawTurn.error) ? (rawTurn.error as unknown as TurnError) : rawTurn.error === null ? null : existing.error,
      startedAt: asNumber(rawTurn.startedAt) ?? existing.startedAt,
      completedAt: asNumber(rawTurn.completedAt) ?? existing.completedAt,
      durationMs: asNumber(rawTurn.durationMs) ?? existing.durationMs
    }
  })
}

export function getActiveTurn(state: UiThreadState | null | undefined): UiTurnState | null {
  if (!state) return null
  if (state.activeTurnId) {
    const found = state.turns.find((turn) => turn.id === state.activeTurnId)
    if (found) return found
  }
  return [...state.turns].reverse().find((turn) => turn.status === 'inProgress') ?? null
}

export function addOptimisticUserMessage(
  state: UiThreadState,
  turnId: string,
  text: string,
  clientMessageId: string,
  attachments: Array<{ name: string; path: string }> = []
): UiThreadState {
  const ensured = ensureTurn(state.turns, turnId, true)
  const turn = ensured.turns[ensured.index]
  const alreadyPresent = turn.items.some((item) => {
    if (item.type !== 'userMessage') return false
    if (item.id === `local:${clientMessageId}` || item.clientId === clientMessageId) return true
    if (!item._local && item.clientId == null && textFromUserContent(item.content) === text) return true
    return false
  })
  if (alreadyPresent) {
    return { ...state, activeTurnId: turnId }
  }

  const localItem: UiItemState = {
    id: `local:${clientMessageId}`,
    type: 'userMessage',
    clientId: clientMessageId,
    content: [
      ...(text ? [{ type: 'text', text, text_elements: [] }] : []),
      ...attachments.map((file) => ({ type: 'localImage', path: file.path, name: file.name }))
    ],
    _local: true,
    _streaming: true
  }
  const updatedTurn: UiTurnState = {
    ...turn,
    status: turn.status === 'completed' || turn.status === 'failed' || turn.status === 'interrupted' ? 'inProgress' : turn.status,
    items: [...turn.items, localItem]
  }
  const turns = [...ensured.turns]
  turns[ensured.index] = updatedTurn
  return {
    ...state,
    turns,
    activeTurnId: turnId,
    preview: state.preview || text.replace(/\s+/g, ' ').trim().slice(0, 160),
    updatedAt: Date.now()
  }
}

export function removeOptimisticUserMessage(state: UiThreadState, turnId: string, clientMessageId: string): UiThreadState {
  return updateTurn(
    state,
    turnId,
    (turn) => ({
      ...turn,
      items: turn.items.filter((item) => !(item._local && item.clientId === clientMessageId && item.id === `local:${clientMessageId}`))
    }),
    false
  )
}

export function settleOptimisticUserMessage(state: UiThreadState, turnId: string, clientMessageId: string): UiThreadState {
  return updateTurn(
    state,
    turnId,
    (turn) => ({
      ...turn,
      items: turn.items.map((item) =>
        item._local && item.clientId === clientMessageId && item.id === `local:${clientMessageId}`
          ? { ...item, _streaming: false }
          : item
      )
    }),
    false
  )
}

export function removeTurn(state: UiThreadState, turnId: string): UiThreadState {
  const turns = state.turns.filter((turn) => turn.id !== turnId)
  if (turns.length === state.turns.length) {
    return state
  }
  const activeTurnId =
    state.activeTurnId === turnId
      ? ([...turns].reverse().find((turn) => turn.status === 'inProgress')?.id ?? null)
      : state.activeTurnId
  return { ...state, turns, activeTurnId, updatedAt: Date.now() }
}

export function migrateOptimisticTurn(
  state: UiThreadState,
  fromTurnId: string,
  toTurnId: string
): UiThreadState {
  if (!fromTurnId || !toTurnId || fromTurnId === toTurnId) {
    return state
  }
  const source = state.turns.find((turn) => turn.id === fromTurnId)
  if (!source) {
    return state
  }
  const targetExists = state.turns.some((turn) => turn.id === toTurnId)
  if (!targetExists) {
    return {
      ...state,
      turns: state.turns.map((turn) => (turn.id === fromTurnId ? { ...turn, id: toTurnId } : turn)),
      activeTurnId: state.activeTurnId === fromTurnId ? toTurnId : state.activeTurnId,
      updatedAt: Date.now()
    }
  }

  const sourceLocals = source.items.filter((item) => item._local)
  const turns: UiTurnState[] = []
  for (const turn of state.turns) {
    if (turn.id === fromTurnId) {
      continue
    }
    if (turn.id !== toTurnId) {
      turns.push(turn)
      continue
    }
    const items = [...turn.items]
    for (const local of sourceLocals) {
      const localText = textFromUserContent(local.content)
      const duplicate = items.some((entry) => {
        if (entry.type !== 'userMessage') return false
        if (local.clientId && entry.clientId === local.clientId) return true
        return textFromUserContent(entry.content) === localText
      })
      if (!duplicate) {
        items.push(local)
      }
    }
    turns.push({ ...turn, items })
  }
  return {
    ...state,
    turns,
    activeTurnId: state.activeTurnId === fromTurnId ? toTurnId : state.activeTurnId,
    updatedAt: Date.now()
  }
}

export function findThreadItem(state: UiThreadState | null | undefined, itemId: string): UiItemState | null {
  if (!state || !itemId) return null
  for (let turnIndex = state.turns.length - 1; turnIndex >= 0; turnIndex -= 1) {
    const items = state.turns[turnIndex].items
    for (let itemIndex = items.length - 1; itemIndex >= 0; itemIndex -= 1) {
      if (items[itemIndex].id === itemId) return items[itemIndex]
    }
  }
  return null
}

export function applyNotification(state: UiThreadState, notification: CodexNotification): UiThreadState {
  const { method, params } = notification
  const threadId = typeof params.threadId === 'string' ? params.threadId : null
  if (threadId && threadId !== state.id) {
    return state
  }

  switch (method) {
    case 'thread/name/updated': {
      const name = typeof params.threadName === 'string' && params.threadName.trim() ? params.threadName.trim() : null
      return { ...state, title: name, updatedAt: Date.now() }
    }
    case 'thread/started': {
      if (!isRecord(params.thread)) return state
      const thread = params.thread
      return {
        ...state,
        title: typeof thread.name === 'string' && thread.name.trim() ? thread.name.trim() : state.title,
        preview: typeof thread.preview === 'string' && thread.preview ? thread.preview : state.preview,
        cwd: typeof thread.cwd === 'string' && thread.cwd ? thread.cwd : state.cwd,
        model: typeof thread.model === 'string' ? thread.model : state.model,
        reasoningEffort:
          typeof thread.reasoningEffort === 'string' ? thread.reasoningEffort : state.reasoningEffort,
        status: thread.status ?? state.status,
        updatedAt: Math.max(state.updatedAt, normalizeTimestampMs(thread.updatedAt))
      }
    }
    case 'thread/status/changed': {
      return { ...state, status: params.status }
    }
    case 'thread/settings/updated': {
      const settings = params.threadSettings
      if (!isRecord(settings)) return state
      const approvalPolicy = approvalPolicyToMode(settings.approvalPolicy)
      return {
        ...state,
        cwd: typeof settings.cwd === 'string' && settings.cwd ? settings.cwd : state.cwd,
        model: typeof settings.model === 'string' ? settings.model : state.model,
        reasoningEffort:
          typeof settings.effort === 'string' ? settings.effort : state.reasoningEffort,
        approvalPolicy: approvalPolicy ?? state.approvalPolicy,
        sandboxMode:
          settings.sandboxPolicy !== undefined
            ? sandboxPolicyToMode(settings.sandboxPolicy)
            : state.sandboxMode
      }
    }
    case 'thread/tokenUsage/updated': {
      const usage = params.tokenUsage
      if (!isRecord(usage) || !isRecord(usage.total) || !isRecord(usage.last)) {
        return state
      }
      return { ...state, tokenUsage: usage as unknown as ThreadTokenUsage }
    }
    case 'turn/started': {
      const turn = params.turn
      if (!isRecord(turn) || typeof turn.id !== 'string') return state
      const next = mergeServerTurn(state, turn, true)
      return { ...next, activeTurnId: turn.id, updatedAt: Date.now() }
    }
    case 'turn/completed': {
      const turn = params.turn
      if (!isRecord(turn) || typeof turn.id !== 'string') return state
      const next = mergeServerTurn(state, turn, false)
      const finalized = updateTurn(next, turn.id, (current) => ({
        ...current,
        items: current.items.map((item) => ({ ...item, _streaming: false })),
        status: asString(turn.status, current.status),
        error: isRecord(turn.error) ? (turn.error as unknown as TurnError) : turn.error === null ? null : current.error
      }))
      return {
        ...finalized,
        activeTurnId: finalized.activeTurnId === turn.id ? null : finalized.activeTurnId,
        updatedAt: Date.now()
      }
    }
    case 'item/started':
    case 'item/completed': {
      const turnId = asString(params.turnId)
      const item = normalizeServerItem(params.item)
      if (!turnId || !item) return state
      const complete = method === 'item/completed'
      return updateTurn(state, turnId, (turn) => upsertItemInTurn(turn, item, complete))
    }
    case 'item/agentMessage/delta': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const delta = asString(params.delta)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'agentMessage', text: '' }),
          (item) => ({ ...item, text: `${asString(item.text)}${delta}` })
        )
      )
    }
    case 'item/plan/delta': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const delta = asString(params.delta)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'plan', text: '' }),
          (item) => ({ ...item, text: `${asString(item.text)}${delta}` })
        )
      )
    }
    case 'item/reasoning/summaryPartAdded': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const summaryIndex = asNumber(params.summaryIndex) ?? 0
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'reasoning', summary: [], content: [] }),
          (item) => ({ ...item, summary: ensureStringPart(item.summary, summaryIndex) })
        )
      )
    }
    case 'item/reasoning/summaryTextDelta': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const summaryIndex = asNumber(params.summaryIndex) ?? 0
      const delta = asString(params.delta)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'reasoning', summary: [], content: [] }),
          (item) => {
            const summary = ensureStringPart(item.summary, summaryIndex)
            summary[summaryIndex] = `${summary[summaryIndex]}${delta}`
            return { ...item, summary }
          }
        )
      )
    }
    case 'item/reasoning/textDelta': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const contentIndex = asNumber(params.contentIndex) ?? 0
      const delta = asString(params.delta)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'reasoning', summary: [], content: [] }),
          (item) => {
            const content = ensureStringPart(item.content, contentIndex)
            content[contentIndex] = `${content[contentIndex]}${delta}`
            return { ...item, content }
          }
        )
      )
    }
    case 'item/commandExecution/outputDelta': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const delta = asString(params.delta)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'commandExecution', command: '', status: 'inProgress', aggregatedOutput: '' }),
          (item) => ({ ...item, aggregatedOutput: `${asString(item.aggregatedOutput)}${delta}` })
        )
      )
    }
    case 'item/fileChange/outputDelta': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const delta = asString(params.delta)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'fileChange', changes: [], status: 'inProgress', output: '' }),
          (item) => ({ ...item, output: `${asString(item.output)}${delta}` })
        )
      )
    }
    case 'item/fileChange/patchUpdated': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'fileChange', changes: [], status: 'inProgress' }),
          (item) => ({ ...item, changes: Array.isArray(params.changes) ? params.changes : [] })
        )
      )
    }
    case 'item/mcpToolCall/progress': {
      const turnId = asString(params.turnId)
      const itemId = asString(params.itemId)
      const message = asString(params.message)
      if (!turnId || !itemId) return state
      return updateTurn(state, turnId, (turn) =>
        updateItem(
          turn,
          itemId,
          () => ({ id: itemId, type: 'mcpToolCall', server: '', tool: '', status: 'inProgress', progress: [] }),
          (item) => ({
            ...item,
            progress: [...(Array.isArray(item.progress) ? (item.progress as string[]) : []), message].slice(-20)
          })
        )
      )
    }
    case 'turn/plan/updated': {
      const turnId = asString(params.turnId)
      if (!turnId) return state
      const plan = Array.isArray(params.plan)
        ? params.plan
            .filter(isRecord)
            .map((entry) => ({ step: asString(entry.step), status: asString(entry.status, 'pending') }))
        : []
      return updateTurn(state, turnId, (turn) => ({
        ...turn,
        plan,
        planExplanation: typeof params.explanation === 'string' ? params.explanation : null
      }))
    }
    case 'turn/diff/updated': {
      const turnId = asString(params.turnId)
      if (!turnId) return state
      return updateTurn(state, turnId, (turn) => ({ ...turn, diff: asString(params.diff) }))
    }
    case 'error': {
      const error = isRecord(params.error) ? params.error : {}
      const message = asString(error.message, 'Codex 返回了未知错误')
      const turnId = asString(params.turnId) || undefined
      const willRetry = params.willRetry === true
      let next = state
      if (turnId) {
        next = updateTurn(next, turnId, (turn) => ({
          ...turn,
          error: { message, codexErrorInfo: error.codexErrorInfo, additionalDetails: typeof error.additionalDetails === 'string' ? error.additionalDetails : null }
        }))
      }
      return appendNotice(next, { level: 'error', message, turnId, willRetry })
    }
    case 'warning': {
      const message = asString(params.message, 'Codex 警告')
      if (!message) return state
      return appendNotice(state, { level: 'warning', message, turnId: asString(params.turnId) || undefined })
    }
    default:
      return state
  }
}

export function reconcileThreadSummary(state: UiThreadState, summary: ThreadSummary): UiThreadState {
  return {
    ...state,
    title: summary.name ?? state.title,
    preview: summary.preview || state.preview,
    cwd: summary.cwd || state.cwd,
    model: summary.model ?? state.model,
    reasoningEffort: summary.reasoningEffort ?? state.reasoningEffort,
    updatedAt: Math.max(state.updatedAt, normalizeTimestampMs(summary.updatedAt)),
    createdAt: Math.min(state.createdAt, normalizeTimestampMs(summary.createdAt)),
    status: summary.status ?? state.status
  }
}
