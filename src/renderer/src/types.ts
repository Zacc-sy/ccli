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

export interface ComposerAttachment {
  id: string
  name: string
  path: string
  kind: 'image'
}

export interface ComposerSkill {
  name: string
  path: string
  description: string
}

export interface ComposerMention {
  name: string
  path: string
  isDirectory?: boolean
}

export interface ComposerTextAttachment {
  id: string
  name: string
  path: string
  text: string
  truncated: boolean
}
