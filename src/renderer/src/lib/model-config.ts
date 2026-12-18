import type {
  ApprovalPolicy,
  BootstrapData,
  CodexModel,
  SandboxMode
} from '@shared/protocol'
import type { SessionConfig } from '../types'
import { reasoningEffortLabel } from './format'
import type { UiThreadState } from './thread-state'

const SANDBOX_MODES: readonly SandboxMode[] = [
  'read-only',
  'workspace-write',
  'danger-full-access'
]
const APPROVAL_POLICIES: readonly ApprovalPolicy[] = [
  'untrusted',
  'on-request',
  'never'
]

export function isSandboxMode(value: unknown): value is SandboxMode {
  return typeof value === 'string' && SANDBOX_MODES.includes(value as SandboxMode)
}

export function isApprovalPolicy(value: unknown): value is ApprovalPolicy {
  return typeof value === 'string' && APPROVAL_POLICIES.includes(value as ApprovalPolicy)
}

export function visibleModels(models: CodexModel[]): CodexModel[] {
  const visible = models.filter((model) => !model.hidden)
  return visible.length > 0 ? visible : models
}

export function getDefaultModel(models: CodexModel[]): CodexModel | null {
  const available = visibleModels(models)
  return available.find((model) => model.isDefault) ?? available[0] ?? null
}

export function resolveModel(
  models: CodexModel[],
  modelValue: string | null | undefined
): CodexModel | null {
  if (!modelValue) return null
  const candidates = [...visibleModels(models), ...models]
  return (
    candidates.find((model) => model.model === modelValue) ??
    candidates.find((model) => model.id === modelValue) ??
    null
  )
}

export function normalizeModelValue(
  models: CodexModel[],
  preferred: string | null | undefined,
  fallback: string | null | undefined
): string | null {
  if (preferred && preferred.trim()) {
    const match = resolveModel(models, preferred.trim())
    return match?.model ?? preferred.trim()
  }
  if (fallback && fallback.trim()) {
    const match = resolveModel(models, fallback.trim())
    return match?.model ?? fallback.trim()
  }
  return getDefaultModel(models)?.model ?? null
}

export interface EffortOption {
  value: string
  label: string
  description: string
}

export function effortOptionsForModel(
  model: CodexModel | null,
  currentEffort: string
): EffortOption[] {
  const options: EffortOption[] = []
  const seen = new Set<string>()

  for (const effort of model?.supportedReasoningEfforts ?? []) {
    if (!effort.reasoningEffort || seen.has(effort.reasoningEffort)) continue
    seen.add(effort.reasoningEffort)
    options.push({
      value: effort.reasoningEffort,
      label: reasoningEffortLabel(effort.reasoningEffort),
      description: effort.description
    })
  }

  if (currentEffort && !seen.has(currentEffort)) {
    seen.add(currentEffort)
    options.push({
      value: currentEffort,
      label: reasoningEffortLabel(currentEffort),
      description: ''
    })
  }

  if (options.length === 0 && model?.defaultReasoningEffort) {
    options.push({
      value: model.defaultReasoningEffort,
      label: reasoningEffortLabel(model.defaultReasoningEffort),
      description: ''
    })
  }

  return options
}

export function normalizeEffortForModel(
  model: CodexModel | null,
  preferred: string | null | undefined
): string {
  const cleanPreferred = typeof preferred === 'string' ? preferred.trim() : ''
  if (!model) return cleanPreferred
  const supported = model.supportedReasoningEfforts.map((effort) => effort.reasoningEffort)
  if (supported.length === 0) return cleanPreferred || model.defaultReasoningEffort || ''
  if (cleanPreferred && supported.includes(cleanPreferred)) return cleanPreferred
  if (model.defaultReasoningEffort && supported.includes(model.defaultReasoningEffort)) {
    return model.defaultReasoningEffort
  }
  return supported[0]
}

export function buildInitialConfig(data: BootstrapData): SessionConfig {
  const provider =
    data.settings.providerId ||
    data.profileProvider ||
    data.configProvider ||
    data.defaultProviderId ||
    'openai'
  const catalog = data.providerCatalog?.[provider] ?? []
  const catalogModel = getDefaultModel(catalog)
  const fallbackModel = getDefaultModel(data.models)
  const isOpenAi = provider === 'openai'
  const model =
    data.settings.model ||
    data.configModel ||
    catalogModel?.model ||
    (isOpenAi ? fallbackModel?.model : null) ||
    null
  const profileEffort = data.profiles.find(
    (entry) => entry.modelProvider === provider
  )?.reasoningEffort
  return {
    cwd: data.settings.lastCwd || data.defaultCwd || '',
    model,
    modelProvider: provider,
    effort:
      data.settings.effort ||
      (isOpenAi
        ? normalizeEffortForModel(catalogModel, catalogModel?.defaultReasoningEffort ?? '')
        : profileEffort ?? catalogModel?.defaultReasoningEffort ?? 'high'),
    sandbox: 'workspace-write',
    approval: 'on-request'
  }
}

export function resolveSessionConfigFromThread(
  thread: UiThreadState,
  models: CodexModel[],
  fallback: SessionConfig,
  defaultCwd = ''
): SessionConfig {
  const cwd = thread.cwd?.trim() || fallback.cwd || defaultCwd
  const modelValue = normalizeModelValue(
    models,
    thread.model?.trim() || null,
    fallback.model
  )
  const resolvedModel = resolveModel(models, modelValue)
  const preferredEffort = thread.reasoningEffort?.trim() || fallback.effort
  const provider = thread.modelProvider?.trim() || fallback.modelProvider
  return {
    cwd,
    model: modelValue,
    modelProvider: provider || null,
    effort: provider === 'openai' ? normalizeEffortForModel(resolvedModel, preferredEffort) : preferredEffort,
    sandbox: isSandboxMode(thread.sandboxMode) ? thread.sandboxMode : fallback.sandbox,
    approval: isApprovalPolicy(thread.approvalPolicy) ? thread.approvalPolicy : fallback.approval
  }
}
