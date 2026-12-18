import { describe, expect, it } from 'vitest'
import type { CodexNotification } from '../src/shared/protocol'
import {
  addOptimisticUserMessage,
  applyNotification,
  createEmptyThreadState,
  getActiveTurn,
  getThreadTitle,
  migrateOptimisticTurn,
  normalizeResumeResponse,
  removeOptimisticUserMessage
} from '../src/renderer/src/lib/thread-state'

function notify(method: string, params: Record<string, unknown>): CodexNotification {
  return { method, params }
}

const base = () => createEmptyThreadState('thread-1', '/tmp/project', 'gpt-5.1')

describe('applyNotification — message streaming', () => {
  it('appends agent message deltas to a new item', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('item/agentMessage/delta', { turnId: 'turn-1', itemId: 'item-1', delta: 'Hello' })
    )
    state = applyNotification(
      state,
      notify('item/agentMessage/delta', { turnId: 'turn-1', itemId: 'item-1', delta: ' world' })
    )
    const turn = state.turns[0]
    expect(turn.id).toBe('turn-1')
    expect(turn.items[0]).toMatchObject({ id: 'item-1', type: 'agentMessage', text: 'Hello world' })
    expect(turn.items[0]._streaming).toBe(true)
  })

  it('keeps existing agent text when a later delta is empty', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('item/agentMessage/delta', { turnId: 'turn-1', itemId: 'item-1', delta: 'keep' })
    )
    state = applyNotification(
      state,
      notify('item/agentMessage/delta', { turnId: 'turn-1', itemId: 'item-1', delta: '' })
    )
    expect((state.turns[0].items[0].text as string)).toBe('keep')
  })
})

describe('applyNotification — reasoning and command output', () => {
  it('assembles reasoning summaries and content', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('item/reasoning/summaryPartAdded', { turnId: 'turn-1', itemId: 'r1', summaryIndex: 0 })
    )
    state = applyNotification(
      state,
      notify('item/reasoning/summaryTextDelta', {
        turnId: 'turn-1',
        itemId: 'r1',
        summaryIndex: 0,
        delta: 'Thinking…'
      })
    )
    state = applyNotification(
      state,
      notify('item/reasoning/textDelta', {
        turnId: 'turn-1',
        itemId: 'r1',
        contentIndex: 0,
        delta: 'raw thought'
      })
    )
    const item = state.turns[0].items[0]
    expect(item.summary).toEqual(['Thinking…'])
    expect(item.content).toEqual(['raw thought'])
  })

  it('accumulates command output and status', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('item/commandExecution/outputDelta', {
        turnId: 'turn-1',
        itemId: 'cmd-1',
        delta: 'line 1\n'
      })
    )
    state = applyNotification(
      state,
      notify('item/commandExecution/outputDelta', {
        turnId: 'turn-1',
        itemId: 'cmd-1',
        delta: 'line 2\n'
      })
    )
    expect((state.turns[0].items[0].aggregatedOutput as string)).toBe('line 1\nline 2\n')
  })
})

describe('applyNotification — turn lifecycle', () => {
  it('marks items as settled when a turn completes', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('item/agentMessage/delta', { turnId: 'turn-1', itemId: 'item-1', delta: 'done' })
    )
    state = applyNotification(
      state,
      notify('turn/completed', {
        turn: {
          id: 'turn-1',
          status: 'completed',
          items: [{ id: 'item-1', type: 'agentMessage', text: 'done' }]
        }
      })
    )
    const turn = state.turns[0]
    expect(turn.status).toBe('completed')
    expect(turn.items[0]._streaming).toBe(false)
    expect(state.activeTurnId).toBeNull()
  })

  it('records turn errors and retry notices', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('error', {
        threadId: 'thread-1',
        turnId: 'turn-1',
        willRetry: true,
        error: { message: 'temporary failure' }
      })
    )
    expect(state.turns[0].error?.message).toBe('temporary failure')
    expect(state.notices[0]).toMatchObject({ level: 'error', willRetry: true })
  })
})

describe('optimistic user messages', () => {
  it('adds a local message and merges it with the server turn', () => {
    let state = base()
    state = addOptimisticUserMessage(state, 'turn-1', 'hello', 'client-1')
    expect(state.turns[0].items[0]).toMatchObject({
      id: 'local:client-1',
      _local: true,
      _streaming: true
    })

    state = applyNotification(
      state,
      notify('turn/started', {
        turn: {
          id: 'turn-1',
          status: 'inProgress',
          items: [
            {
              id: 'server-user-1',
              type: 'userMessage',
              clientId: 'client-1',
              content: [{ type: 'text', text: 'hello' }]
            }
          ]
        }
      })
    )
    const userItems = state.turns[0].items.filter((item) => item.type === 'userMessage')
    expect(userItems).toHaveLength(1)
    expect(userItems[0].id).toBe('server-user-1')
  })

  it('removes an optimistic message on failure', () => {
    let state = base()
    state = addOptimisticUserMessage(state, 'turn-1', 'hello', 'client-1')
    state = removeOptimisticUserMessage(state, 'turn-1', 'client-1')
    expect(state.turns[0].items).toHaveLength(0)
  })

  it('migrates a pending turn id to the server turn id', () => {
    let state = base()
    state = addOptimisticUserMessage(state, 'pending:client-1', 'hello', 'client-1')
    state = migrateOptimisticTurn(state, 'pending:client-1', 'turn-1')
    expect(state.turns).toHaveLength(1)
    expect(state.turns[0].id).toBe('turn-1')
    expect(state.activeTurnId).toBe('turn-1')
  })
})

describe('thread metadata', () => {
  it('derives a title from the first user message', () => {
    const state = base()
    state.turns.push({
      id: 'turn-1',
      status: 'completed',
      error: null,
      items: [
        {
          id: 'u1',
          type: 'userMessage',
          content: [{ type: 'text', text: 'Fix the login bug' }]
        }
      ]
    })
    expect(getThreadTitle(state)).toBe('Fix the login bug')
  })

  it('normalizes a resume response with policy fields', () => {
    const state = normalizeResumeResponse({
      thread: {
        id: 'thread-1',
        turns: [],
        cwd: '/tmp/project',
        model: 'gpt-5.1'
      },
      model: 'gpt-5.1',
      approvalPolicy: { granular: true },
      sandbox: { type: 'readOnly' }
    })
    expect(state.id).toBe('thread-1')
    expect(state.model).toBe('gpt-5.1')
    expect(state.approvalPolicy).toBe('on-request')
    expect(state.sandboxMode).toBe('read-only')
  })

  it('tracks the active turn', () => {
    let state = base()
    state = applyNotification(
      state,
      notify('turn/started', { turn: { id: 'turn-1', status: 'inProgress', items: [] } })
    )
    expect(getActiveTurn(state)?.id).toBe('turn-1')
  })
})
