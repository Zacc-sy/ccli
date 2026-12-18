import { describe, expect, it } from 'vitest'
import {
  buildPermissionResponse,
  getCommandAvailableDecisions,
  normalizeServerRequestResponse
} from '../src/shared/approvals'

describe('getCommandAvailableDecisions', () => {
  it('returns defaults when the server omits availableDecisions', () => {
    expect(getCommandAvailableDecisions({})).toEqual([
      'accept',
      'acceptForSession',
      'decline',
      'cancel'
    ])
  })

  it('filters unsupported decisions from the server list', () => {
    expect(
      getCommandAvailableDecisions({ availableDecisions: ['accept', 'decline', 'mystery'] })
    ).toEqual(['accept', 'decline'])
  })
})

describe('normalizeServerRequestResponse — command approval', () => {
  it('accepts a decision offered by the server', () => {
    const result = normalizeServerRequestResponse(
      'item/commandExecution/requestApproval',
      { availableDecisions: ['accept', 'decline'] },
      { decision: 'accept' }
    )
    expect(result).toEqual({ decision: 'accept' })
  })

  it('rejects a decision that the server did not offer', () => {
    expect(() =>
      normalizeServerRequestResponse(
        'item/commandExecution/requestApproval',
        { availableDecisions: ['accept'] },
        { decision: 'decline' }
      )
    ).toThrow()
  })
})

describe('normalizeServerRequestResponse — permissions', () => {
  const params = {
    permissions: {
      network: { allowed: ['example.com'] },
      fileSystem: { write: ['/tmp/project'] }
    }
  }

  it('decline grants nothing', () => {
    expect(buildPermissionResponse(params, 'decline')).toEqual({
      permissions: {},
      scope: 'turn'
    })
  })

  it('turn scope echoes the requested permissions', () => {
    const result = normalizeServerRequestResponse(
      'item/permissions/requestApproval',
      params,
      { permissions: params.permissions, scope: 'turn' }
    )
    expect(result).toEqual({ permissions: params.permissions, scope: 'turn' })
  })

  it('session scope is preserved when permissions are granted', () => {
    const result = normalizeServerRequestResponse(
      'item/permissions/requestApproval',
      params,
      { permissions: params.permissions, scope: 'session' }
    )
    expect((result as { scope: string }).scope).toBe('session')
  })

  it('refuses to grant permissions that were not requested', () => {
    expect(() =>
      normalizeServerRequestResponse(
        'item/permissions/requestApproval',
        { permissions: { network: null, fileSystem: null } },
        { permissions: { network: { allowed: ['example.com'] } }, scope: 'turn' }
      )
    ).toThrow()
  })
})

describe('normalizeServerRequestResponse — user input', () => {
  const params = {
    questions: [{ id: 'q1', header: 'Plan', question: 'Which plan?' }]
  }

  it('accepts a non-empty answer', () => {
    const result = normalizeServerRequestResponse('item/tool/requestUserInput', params, {
      answers: { q1: { answers: ['the first plan'] } }
    })
    expect(result).toEqual({ answers: { q1: { answers: ['the first plan'] } } })
  })

  it('rejects blank answers', () => {
    expect(() =>
      normalizeServerRequestResponse('item/tool/requestUserInput', params, {
        answers: { q1: { answers: ['   '] } }
      })
    ).toThrow()
  })

  it('rejects answers to unknown questions', () => {
    expect(() =>
      normalizeServerRequestResponse('item/tool/requestUserInput', params, {
        answers: { other: { answers: ['x'] } }
      })
    ).toThrow()
  })
})

describe('normalizeServerRequestResponse — MCP elicitation', () => {
  it('accepts a form response with content', () => {
    const result = normalizeServerRequestResponse(
      'mcpServer/elicitation/request',
      { mode: 'form' },
      { action: 'accept', content: { name: 'value' } }
    )
    expect(result).toEqual({ action: 'accept', content: { name: 'value' }, _meta: null })
  })

  it('normalizes decline responses', () => {
    const result = normalizeServerRequestResponse(
      'mcpServer/elicitation/request',
      { mode: 'form' },
      { action: 'decline' }
    )
    expect(result).toEqual({ action: 'decline', content: null, _meta: null })
  })

  it('refuses to auto-accept user verification', () => {
    expect(() =>
      normalizeServerRequestResponse(
        'mcpServer/elicitation/request',
        { mode: 'openai/userVerification' },
        { action: 'accept' }
      )
    ).toThrow()
  })
})

describe('normalizeServerRequestResponse — legacy approvals', () => {
  it('maps legacy command decisions', () => {
    expect(
      normalizeServerRequestResponse('execCommandApproval', {}, { decision: 'approved' })
    ).toEqual({ decision: 'approved' })
  })

  it('maps legacy denial with a reason', () => {
    expect(
      normalizeServerRequestResponse('applyPatchApproval', {}, {
        decision: { denied: { rejection: 'not safe' } }
      })
    ).toEqual({ decision: { denied: { rejection: 'not safe' } } })
  })

  it('rejects unknown legacy decisions', () => {
    expect(() =>
      normalizeServerRequestResponse('execCommandApproval', {}, { decision: 'maybe' })
    ).toThrow()
  })
})
