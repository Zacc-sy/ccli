import { describe, expect, it } from 'vitest'
import type { AllowedRpcMethod } from '../src/shared/protocol'
import { validateRpcCall } from '../src/main/rpc-policy'

describe('validateRpcCall — turn/start', () => {
  it('normalizes text input and drops unknown fields', () => {
    const result = validateRpcCall('turn/start', {
      threadId: 'thread-1',
      input: [{ type: 'text', text: 'hello world' }],
      clientUserMessageId: 'msg-1',
      model: 'gpt-5.1',
      effort: 'high',
      cwd: '/tmp/project',
      approvalPolicy: 'on-request',
      sandboxPolicy: { type: 'readOnly' },
      sneaky: 'drop me'
    })
    expect(result).toEqual({
      threadId: 'thread-1',
      input: [{ type: 'text', text: 'hello world', text_elements: [] }],
      clientUserMessageId: 'msg-1',
      model: 'gpt-5.1',
      effort: 'high',
      cwd: '/tmp/project',
      approvalPolicy: 'on-request',
      sandboxPolicy: { type: 'readOnly', networkAccess: false }
    })
  })

  it('rejects non-text input', () => {
    expect(() =>
      validateRpcCall('turn/start', {
        threadId: 'thread-1',
        input: [{ type: 'image', image: 'data:...' }]
      })
    ).toThrow()
  })

  it('rejects blank messages', () => {
    expect(() =>
      validateRpcCall('turn/start', { threadId: 'thread-1', input: [{ type: 'text', text: '   ' }] })
    ).toThrow()
  })
})

describe('validateRpcCall — attachments and mentions', () => {
  it('accepts localImage, skill and mention input', () => {
    const result = validateRpcCall('turn/start', {
      threadId: 'thread-1',
      input: [
        { type: 'localImage', path: '/tmp/image.png' },
        { type: 'skill', name: 'documents', path: '/tmp/SKILL.md' },
        { type: 'mention', name: 'README.md', path: '/tmp/README.md' }
      ]
    })
    expect(result.input).toEqual([
      { type: 'localImage', path: '/tmp/image.png' },
      { type: 'skill', name: 'documents', path: '/tmp/SKILL.md' },
      { type: 'mention', name: 'README.md', path: '/tmp/README.md' }
    ])
  })

  it('rejects relative image paths', () => {
    expect(() =>
      validateRpcCall('turn/start', {
        threadId: 'thread-1',
        input: [{ type: 'localImage', path: 'relative.png' }]
      })
    ).toThrow()
  })
})

describe('validateRpcCall — thread sections', () => {
  it('normalizes section list/create/update/delete', () => {
    expect(validateRpcCall('threadSection/list', { limit: 100, cursor: 'c1' })).toEqual({
      limit: 100,
      cursor: 'c1'
    })
    expect(validateRpcCall('threadSection/create', { name: 'Work' })).toEqual({ name: 'Work' })
    expect(
      validateRpcCall('threadSection/update', { sectionId: 's1', name: 'Renamed' })
    ).toEqual({ sectionId: 's1', name: 'Renamed' })
    expect(validateRpcCall('threadSection/delete', { sectionId: 's1' })).toEqual({
      sectionId: 's1'
    })
  })

  it('moves a thread into or out of a section', () => {
    expect(
      validateRpcCall('thread/section/move', { threadId: 't1', sectionId: 's1' })
    ).toEqual({ threadId: 't1', sectionId: 's1' })
    expect(
      validateRpcCall('thread/section/move', { threadId: 't1', sectionId: null })
    ).toEqual({ threadId: 't1', sectionId: null })
  })
})

describe('validateRpcCall — goals, review, MCP reload', () => {
  it('validates goal get/set/clear', () => {
    expect(validateRpcCall('thread/goal/get', { threadId: 't1' })).toEqual({ threadId: 't1' })
    expect(
      validateRpcCall('thread/goal/set', {
        threadId: 't1',
        objective: 'Ship it',
        status: 'active'
      })
    ).toEqual({ threadId: 't1', objective: 'Ship it', status: 'active' })
    expect(validateRpcCall('thread/goal/clear', { threadId: 't1' })).toEqual({ threadId: 't1' })
  })

  it('only allows uncommitted-changes review', () => {
    expect(
      validateRpcCall('review/start', {
        threadId: 't1',
        target: { type: 'uncommittedChanges' },
        delivery: 'inline'
      })
    ).toEqual({
      threadId: 't1',
      target: { type: 'uncommittedChanges' },
      delivery: 'inline'
    })
    expect(() =>
      validateRpcCall('review/start', {
        threadId: 't1',
        target: { type: 'commit', sha: 'abc' }
      })
    ).toThrow()
  })

  it('accepts MCP reload without params', () => {
    expect(validateRpcCall('config/mcpServer/reload', {})).toEqual({})
  })
})

describe('validateRpcCall — thread/start', () => {
  it('keeps only supported fields and validates enums', () => {
    const result = validateRpcCall('thread/start', {
      cwd: '/tmp/project',
      model: 'gpt-5.1',
      approvalPolicy: 'never',
      sandbox: 'read-only',
      extra: true
    })
    expect(result).toEqual({
      cwd: '/tmp/project',
      model: 'gpt-5.1',
      approvalPolicy: 'never',
      sandbox: 'read-only'
    })
  })

  it('rejects relative cwd paths', () => {
    expect(() => validateRpcCall('thread/start', { cwd: 'relative/path' })).toThrow()
  })

  it('rejects invalid sandbox modes', () => {
    expect(() => validateRpcCall('thread/start', { sandbox: 'yolo' })).toThrow()
  })
})

describe('validateRpcCall — thread/list', () => {
  it('keeps supported filters and drops the rest', () => {
    const result = validateRpcCall('thread/list', {
      limit: 50,
      cursor: 'abc',
      cwd: '/tmp/project',
      searchTerm: 'bug',
      archived: true,
      sortKey: 'updated_at',
      sortDirection: 'desc',
      secret: 'nope'
    })
    expect(result).toEqual({
      limit: 50,
      cursor: 'abc',
      cwd: '/tmp/project',
      searchTerm: 'bug',
      archived: true,
      sortKey: 'updated_at',
      sortDirection: 'desc'
    })
  })
})

describe('validateRpcCall — required fields', () => {
  it('requires threadId for turn/interrupt', () => {
    expect(() => validateRpcCall('turn/interrupt', { turnId: 'turn-1' })).toThrow()
  })

  it('requires expectedTurnId for turn/steer', () => {
    expect(() =>
      validateRpcCall('turn/steer', {
        threadId: 'thread-1',
        input: [{ type: 'text', text: 'hi' }]
      })
    ).toThrow()
  })

  it('throws for an unsupported method', () => {
    expect(() =>
      validateRpcCall('turn/dangerous' as unknown as AllowedRpcMethod, {})
    ).toThrow()
  })
})

describe('validateRpcCall — plugins', () => {
  it('accepts local plugin list params', () => {
    const result = validateRpcCall('plugin/list', {
      cwds: ['/tmp/project'],
      marketplaceKinds: ['local'],
      forceRefetch: false
    })
    expect(result).toEqual({
      cwds: ['/tmp/project'],
      marketplaceKinds: ['local'],
      forceRefetch: false
    })
  })

  it('requires searchTerm for plugin search', () => {
    expect(() => validateRpcCall('plugin/search', {})).toThrow()
  })

  it('requires pluginId for uninstall', () => {
    expect(() => validateRpcCall('plugin/uninstall', {})).toThrow()
  })

  it('requires source for marketplace add', () => {
    expect(() => validateRpcCall('marketplace/add', {})).toThrow()
  })

  it('requires enabled for skills config write', () => {
    expect(() => validateRpcCall('skills/config/write', { path: '/tmp/skill' })).toThrow()
    expect(
      validateRpcCall('skills/config/write', { path: '/tmp/skill', enabled: false })
    ).toEqual({ path: '/tmp/skill', enabled: false })
  })

  it('validates MCP status params', () => {
    const result = validateRpcCall('mcpServerStatus/list', {
      detail: 'toolsAndAuthOnly',
      limit: 50,
      serverName: 'demo'
    })
    expect(result).toEqual({ detail: 'toolsAndAuthOnly', limit: 50, serverName: 'demo' })
  })
})
