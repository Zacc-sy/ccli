import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type { AppSettings } from '../shared/protocol'

type SettingsInput = Partial<Record<keyof AppSettings, unknown>>

function sanitizeStringMap(value: unknown, maxEntries = 64): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, string> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!key || key.length > 128 || Object.keys(result).length >= maxEntries) continue
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (!trimmed || trimmed.length > 2048) continue
    result[key] = trimmed
  }
  return result
}

function sanitizeProjectList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const result: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const trimmed = entry.trim()
    if (!trimmed || trimmed.length > 4096 || !isAbsolute(trimmed)) continue
    const resolved = resolve(trimmed)
    if (!result.includes(resolved)) result.push(resolved)
    if (result.length >= 100) break
  }
  return result
}

function sanitizeModelOptions(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, string[]> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!key || key.length > 128 || Object.keys(result).length >= 64) continue
    if (!Array.isArray(raw)) continue
    const models = raw
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0 && entry.length <= 128)
      .slice(0, 100)
    if (models.length > 0) result[key] = models
  }
  return result
}

function sanitizeString(value: unknown, maxLength = 4096): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length === 0 || trimmed.length > maxLength ? null : trimmed
}

export function sanitizeSettings(raw: unknown, defaultCwd: string): AppSettings {
  const input = raw && typeof raw === 'object' ? (raw as SettingsInput) : {}
  const codexBinary = sanitizeString(input.codexBinary) ?? ''
  const lastCwdRaw = sanitizeString(input.lastCwd)
  const lastCwd = lastCwdRaw && isAbsolute(lastCwdRaw) ? resolve(lastCwdRaw) : resolve(defaultCwd)
  const profile = sanitizeString(input.profile, 128) ?? 'default'
  const providerId = sanitizeString(input.providerId, 128) ?? ''
  const model = sanitizeString(input.model, 128) ?? ''
  const effort = sanitizeString(input.effort, 64) ?? ''
  const modelOptions = sanitizeModelOptions(input.modelOptions)
  const providerBaseUrl = sanitizeStringMap(input.providerBaseUrl)
  const projects = sanitizeProjectList(input.projects)
  const archivedProjects = sanitizeProjectList(input.archivedProjects)
  const updateManifestUrl = sanitizeString(input.updateManifestUrl, 2048) ?? ''
  return {
    codexBinary,
    lastCwd,
    profile,
    providerId,
    model,
    effort,
    modelOptions,
    providerBaseUrl,
    projects,
    archivedProjects,
    updateManifestUrl
  }
}

export class SettingsStore {
  private readonly filePath: string
  private readonly defaultCwd: string

  constructor(
    private readonly dataDir: string,
    defaultCwd: string
  ) {
    this.filePath = join(dataDir, 'settings.json')
    this.defaultCwd = resolve(defaultCwd)
  }

  async load(): Promise<AppSettings> {
    try {
      const content = await readFile(this.filePath, 'utf8')
      return sanitizeSettings(JSON.parse(content), this.defaultCwd)
    } catch {
      return {
        codexBinary: '',
        lastCwd: this.defaultCwd,
        profile: 'default',
        providerId: '',
        model: '',
        effort: '',
        modelOptions: {},
        providerBaseUrl: {},
        projects: [],
        archivedProjects: [],
        updateManifestUrl: ''
      }
    }
  }

  async save(patch: Partial<AppSettings>): Promise<AppSettings> {
    const current = await this.load()
    const next: AppSettings = { ...current }
    if (patch.codexBinary !== undefined) {
      if (typeof patch.codexBinary !== 'string' || patch.codexBinary.length > 4096) {
        throw new Error('无效的 Codex 可执行文件路径')
      }
      next.codexBinary = patch.codexBinary.trim()
    }
    if (patch.lastCwd !== undefined) {
      const lastCwd = sanitizeString(patch.lastCwd)
      if (!lastCwd || !isAbsolute(lastCwd)) {
        throw new Error('工作目录必须是绝对路径')
      }
      next.lastCwd = resolve(lastCwd)
    }
    if (patch.profile !== undefined) {
      const profile = typeof patch.profile === 'string' ? patch.profile.trim() : ''
      if (!profile || profile.length > 128 || !/^[A-Za-z0-9._-]+$/.test(profile)) {
        throw new Error('配置 Profile 名称无效')
      }
      next.profile = profile
    }
    if (patch.providerId !== undefined) {
      const providerId = typeof patch.providerId === 'string' ? patch.providerId.trim() : ''
      if (providerId.length > 128) throw new Error('供应商 ID 无效')
      next.providerId = providerId
    }
    if (patch.model !== undefined) {
      const model = typeof patch.model === 'string' ? patch.model.trim() : ''
      if (model.length > 128) throw new Error('模型名称无效')
      next.model = model
    }
    if (patch.effort !== undefined) {
      const effort = typeof patch.effort === 'string' ? patch.effort.trim() : ''
      if (effort.length > 64) throw new Error('思考强度无效')
      next.effort = effort
    }
    if (patch.modelOptions !== undefined) {
      next.modelOptions = sanitizeModelOptions(patch.modelOptions)
    }
    if (patch.providerBaseUrl !== undefined) {
      next.providerBaseUrl = sanitizeStringMap(patch.providerBaseUrl)
    }
    if (patch.projects !== undefined) {
      next.projects = sanitizeProjectList(patch.projects)
    }
    if (patch.archivedProjects !== undefined) {
      next.archivedProjects = sanitizeProjectList(patch.archivedProjects)
    }
    if (patch.updateManifestUrl !== undefined) {
      next.updateManifestUrl = sanitizeString(patch.updateManifestUrl, 2048) ?? ''
    }

    await mkdir(this.dataDir, { recursive: true })
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`
    await writeFile(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    try {
      await rename(temporaryPath, this.filePath)
    } catch {
      await writeFile(this.filePath, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    }
    return next
  }

  get path(): string {
    return this.filePath
  }
}
