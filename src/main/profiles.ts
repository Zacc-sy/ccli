import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AppSettings, CodexModel } from '../shared/protocol'

export interface ProfileProvider {
  id: string
  name: string | null
  baseUrl: string | null
  envKey: string | null
  wireApi: string | null
}

export interface CodexProfile {
  id: string
  name: string
  filePath: string
  active: boolean
  model: string | null
  modelProvider: string | null
  reasoningEffort: string | null
  contextWindow: number | null
  catalogJson: string | null
  providers: ProfileProvider[]
}

interface ParsedToml {
  top: Record<string, string>
  providers: Record<string, Record<string, string>>
}

function parseTomlValue(raw: string): string {
  const value = raw.trim()
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value) as string
    } catch {
      return value.slice(1, -1)
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1)
  }
  return value.replace(/\s+#.*$/, '').trim()
}

function parseToml(text: string): ParsedToml {
  const top: Record<string, string> = {}
  const providers: Record<string, Record<string, string>> = {}
  let section: string | null = null

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const sectionMatch = line.match(/^\[([^\]]+)\]$/)
    if (sectionMatch) {
      section = sectionMatch[1].trim().replace(/^"|"$/g, '')
      if (section.startsWith('model_providers.')) {
        const id = section.slice('model_providers.'.length).trim().replace(/^"|"$/g, '')
        if (id && !providers[id]) providers[id] = {}
      }
      continue
    }

    const pair = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/)
    if (!pair) continue
    const key = pair[1]
    const value = parseTomlValue(pair[2])

    if (section && section.startsWith('model_providers.')) {
      const id = section.slice('model_providers.'.length).trim().replace(/^"|"$/g, '')
      if (providers[id]) providers[id][key] = value
    } else if (!section) {
      top[key] = value
    }
  }

  return { top, providers }
}

function buildProfile(id: string, name: string, filePath: string, active: boolean, text: string): CodexProfile {
  const parsed = parseToml(text)
  const providers: ProfileProvider[] = Object.entries(parsed.providers).map(([providerId, values]) => ({
    id: providerId,
    name: values.name ?? null,
    baseUrl: values.base_url ?? null,
    envKey: values.env_key ?? null,
    wireApi: values.wire_api ?? null
  }))
  const contextWindow = Number(parsed.top.model_context_window)
  return {
    id,
    name,
    filePath,
    active,
    model: parsed.top.model ?? null,
    modelProvider: parsed.top.model_provider ?? null,
    reasoningEffort: parsed.top.model_reasoning_effort ?? null,
    contextWindow: Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : null,
    catalogJson: parsed.top.model_catalog_json ?? null,
    providers
  }
}

export function defaultCodexHome(): string {
  return process.env.CODEX_HOME || join(homedir(), '.codex')
}

export async function discoverProfiles(codexHome: string = defaultCodexHome()): Promise<CodexProfile[]> {
  const profiles: CodexProfile[] = []
  let entries: string[] = []
  try {
    entries = await readdir(codexHome)
  } catch {
    return profiles
  }

  const configPath = join(codexHome, 'config.toml')
  try {
    const text = await readFile(configPath, 'utf8')
    profiles.push(buildProfile('default', '默认配置', configPath, true, text))
  } catch {
    // The active config may not exist yet.
  }

  const profileFiles = entries
    .filter((entry) => entry.endsWith('.config.toml'))
    .sort()

  for (const entry of profileFiles) {
    const filePath = join(codexHome, entry)
    try {
      const text = await readFile(filePath, 'utf8')
      const id = entry.slice(0, -'.config.toml'.length)
      profiles.push(buildProfile(id, id, filePath, false, text))
    } catch {
      // Skip unreadable profile files.
    }
  }

  return profiles
}

function tomlString(value: string): string {
  return JSON.stringify(value)
}

export function parseCatalogModels(raw: unknown): CodexModel[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { models?: unknown }).models)
      ? (raw as { models: unknown[] }).models
      : []
  const models: CodexModel[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const item = entry as Record<string, unknown>
    const slug = typeof item.slug === 'string' ? item.slug : typeof item.model === 'string' ? item.model : null
    if (!slug) continue
    const efforts = Array.isArray(item.supported_reasoning_levels)
      ? item.supported_reasoning_levels
          .filter((level): level is Record<string, unknown> => Boolean(level) && typeof level === 'object')
          .map((level) => ({
            reasoningEffort: String(level.effort ?? ''),
            description: typeof level.description === 'string' ? level.description : ''
          }))
          .filter((level) => level.reasoningEffort.length > 0)
      : Array.isArray(item.supportedReasoningEfforts)
        ? item.supportedReasoningEfforts
            .filter((level): level is Record<string, unknown> => Boolean(level) && typeof level === 'object')
            .map((level) => ({
              reasoningEffort: String(level.reasoningEffort ?? level.effort ?? ''),
              description: typeof level.description === 'string' ? level.description : ''
            }))
            .filter((level) => level.reasoningEffort.length > 0)
        : []
    models.push({
      id: slug,
      model: slug,
      displayName: typeof item.display_name === 'string' && item.display_name ? item.display_name : slug,
      description: typeof item.description === 'string' ? item.description : '',
      hidden: false,
      isDefault: false,
      defaultReasoningEffort:
        typeof item.default_reasoning_level === 'string'
          ? item.default_reasoning_level
          : typeof item.defaultReasoningEffort === 'string'
            ? item.defaultReasoningEffort
            : efforts[0]?.reasoningEffort ?? 'medium',
      supportedReasoningEfforts: efforts
    })
  }
  return models
}

export async function readModelsCache(codexHome: string = defaultCodexHome()): Promise<CodexModel[]> {
  try {
    const text = await readFile(join(codexHome, 'models_cache.json'), 'utf8')
    return parseCatalogModels(JSON.parse(text))
  } catch {
    return []
  }
}

export function buildProviderCatalog(
  providers: Array<{ id: string }>,
  profiles: CodexProfile[],
  settings: AppSettings,
  openAiModels: CodexModel[]
): Record<string, CodexModel[]> {
  const genericEfforts = [
    { reasoningEffort: 'low', description: '低' },
    { reasoningEffort: 'medium', description: '中' },
    { reasoningEffort: 'high', description: '高' },
    { reasoningEffort: 'max', description: '最大' }
  ]
  const makeCustomModel = (model: string, providerId: string): CodexModel => {
    const profile = profiles.find((entry) => entry.modelProvider === providerId)
    const defaultEffort = profile?.reasoningEffort ?? 'high'
    const efforts = genericEfforts.some((entry) => entry.reasoningEffort === defaultEffort)
      ? genericEfforts
      : [{ reasoningEffort: defaultEffort, description: '' }, ...genericEfforts]
    return {
      id: model,
      model,
      displayName: model,
      description: '',
      hidden: false,
      isDefault: false,
      defaultReasoningEffort: defaultEffort,
      supportedReasoningEfforts: efforts
    }
  }

  const catalog: Record<string, CodexModel[]> = {}
  for (const provider of providers) {
    const configured = settings.modelOptions[provider.id]
    if (Array.isArray(configured) && configured.length > 0) {
      catalog[provider.id] = configured.map((model) => makeCustomModel(model, provider.id))
    } else if (provider.id === 'openai') {
      catalog[provider.id] = openAiModels
    } else {
      const profile = profiles.find((entry) => entry.modelProvider === provider.id && entry.model)
      catalog[provider.id] = profile?.model ? [makeCustomModel(profile.model, provider.id)] : []
    }
  }
  return catalog
}

export function profileArgs(profile: CodexProfile | null, settings?: AppSettings | null): string[] {
  if (!profile) return []
  const args: string[] = []
  const push = (key: string, value: string): void => {
    args.push('-c', `${key}=${value}`)
  }

  if (profile.model) push('model', tomlString(profile.model))
  // Do not set a global model_provider: the app-server scopes thread/list to
  // the default provider's projects, which would hide threads from other
  // projects. The provider is passed per thread/start instead.
  if (profile.reasoningEffort) push('model_reasoning_effort', tomlString(profile.reasoningEffort))
  if (profile.contextWindow) push('model_context_window', String(profile.contextWindow))
  if (profile.catalogJson) push('model_catalog_json', tomlString(profile.catalogJson))

  for (const provider of profile.providers) {
    if (provider.name) push(`model_providers.${provider.id}.name`, tomlString(provider.name))
    const baseUrl = settings?.providerBaseUrl?.[provider.id] || provider.baseUrl
    if (baseUrl) push(`model_providers.${provider.id}.base_url`, tomlString(baseUrl))
    if (provider.envKey) push(`model_providers.${provider.id}.env_key`, tomlString(provider.envKey))
    if (provider.wireApi) push(`model_providers.${provider.id}.wire_api`, tomlString(provider.wireApi))
  }

  return args
}
