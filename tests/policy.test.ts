import { describe, expect, it } from 'vitest'
import {
  approvalPolicyToMode,
  sandboxModeToTurnPolicy,
  sandboxPolicyToMode
} from '../src/shared/policy'

describe('sandboxModeToTurnPolicy', () => {
  it('maps read-only without network', () => {
    expect(sandboxModeToTurnPolicy('read-only')).toEqual({
      type: 'readOnly',
      networkAccess: false
    })
  })

  it('maps danger-full-access', () => {
    expect(sandboxModeToTurnPolicy('danger-full-access')).toEqual({
      type: 'dangerFullAccess'
    })
  })

  it('maps workspace-write with empty roots and no network', () => {
    expect(sandboxModeToTurnPolicy('workspace-write')).toEqual({
      type: 'workspaceWrite',
      writableRoots: [],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false
    })
  })
})

describe('sandboxPolicyToMode', () => {
  it('recognizes readOnly', () => {
    expect(sandboxPolicyToMode({ type: 'readOnly' })).toBe('read-only')
  })

  it('recognizes dangerFullAccess', () => {
    expect(sandboxPolicyToMode({ type: 'dangerFullAccess' })).toBe('danger-full-access')
  })

  it('falls back to workspace-write for unknown or empty values', () => {
    expect(sandboxPolicyToMode(undefined)).toBe('workspace-write')
    expect(sandboxPolicyToMode('nonsense')).toBe('workspace-write')
    expect(sandboxPolicyToMode({ type: 'mystery' })).toBe('workspace-write')
  })
})

describe('approvalPolicyToMode', () => {
  it('passes through string policies', () => {
    expect(approvalPolicyToMode('untrusted')).toBe('untrusted')
    expect(approvalPolicyToMode('on-request')).toBe('on-request')
    expect(approvalPolicyToMode('never')).toBe('never')
  })

  it('maps granular policy objects to on-request', () => {
    expect(approvalPolicyToMode({ granular: {} })).toBe('on-request')
  })

  it('returns undefined for unknown values', () => {
    expect(approvalPolicyToMode('sometimes')).toBeUndefined()
    expect(approvalPolicyToMode(42)).toBeUndefined()
  })
})
