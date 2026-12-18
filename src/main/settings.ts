import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type { AppSettings } from '../shared/protocol'

type SettingsInput = Partial<Record<keyof AppSettings, unknown>>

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
  return { codexBinary, lastCwd }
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
      return { codexBinary: '', lastCwd: this.defaultCwd }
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
