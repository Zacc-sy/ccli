import type { ApprovalPolicy, SandboxMode } from './protocol'

export type TurnSandboxPolicy =
  | { type: 'dangerFullAccess' }
  | { type: 'readOnly'; networkAccess: boolean }
  | {
      type: 'workspaceWrite'
      writableRoots: string[]
      networkAccess: boolean
      excludeTmpdirEnvVar: boolean
      excludeSlashTmp: boolean
    }

export function sandboxModeToTurnPolicy(mode: SandboxMode): TurnSandboxPolicy {
  switch (mode) {
    case 'read-only':
      return { type: 'readOnly', networkAccess: false }
    case 'danger-full-access':
      return { type: 'dangerFullAccess' }
    case 'workspace-write':
    default:
      return {
        type: 'workspaceWrite',
        writableRoots: [],
        networkAccess: false,
        excludeTmpdirEnvVar: false,
        excludeSlashTmp: false
      }
  }
}

export function sandboxPolicyToMode(policy: unknown): SandboxMode {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return 'workspace-write'
  }
  const type = (policy as Record<string, unknown>).type
  if (type === 'readOnly') {
    return 'read-only'
  }
  if (type === 'dangerFullAccess') {
    return 'danger-full-access'
  }
  return 'workspace-write'
}

export function approvalPolicyToMode(policy: unknown): ApprovalPolicy | undefined {
  if (policy === 'untrusted' || policy === 'on-request' || policy === 'never') {
    return policy
  }
  if (policy && typeof policy === 'object' && !Array.isArray(policy) && 'granular' in policy) {
    return 'on-request'
  }
  return undefined
}
