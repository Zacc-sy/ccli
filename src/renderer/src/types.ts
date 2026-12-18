import type { ApprovalPolicy, SandboxMode } from '@shared/protocol'

export interface SessionConfig {
  cwd: string
  model: string | null
  modelProvider: string | null
  effort: string
  sandbox: SandboxMode
  approval: ApprovalPolicy
}

export interface GlobalNotice {
  id: string
  level: 'warning' | 'error'
  message: string
}
