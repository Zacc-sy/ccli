import { spawn } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

export interface ResolvedCodexBinary {
  path: string
  version: string
}

function candidateFileNames(baseName: string): string[] {
  if (process.platform !== 'win32') {
    return [baseName]
  }
  const pathExtensions = (process.env.PATHEXT ?? '.EXE;.CMD;.BAT')
    .split(';')
    .map((extension) => extension.trim())
    .filter(Boolean)
  return pathExtensions.map((extension) => `${baseName}${extension.toLowerCase()}`)
}

export function findExecutablesOnPath(
  commandName: string,
  pathValue: string | undefined = process.env.PATH
): string[] {
  if (!pathValue) {
    return []
  }
  const directories = pathValue.split(delimiter).filter(Boolean)
  const names = candidateFileNames(commandName)
  const found: string[] = []
  for (const directory of directories) {
    for (const name of names) {
      found.push(join(directory, name))
    }
  }
  return found
}

async function isExecutableFile(candidate: string): Promise<boolean> {
  try {
    const info = await stat(candidate)
    if (!info.isFile()) {
      return false
    }
    await access(candidate, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

function parseVersion(rawOutput: string): string {
  const normalized = rawOutput.replace(/\r/g, '').trim()
  const match = normalized.match(/codex(?:-cli)?\s+(?:v)?([^\s]+)/i)
  if (match?.[1]) {
    return match[1]
  }
  const firstLine = normalized.split('\n').find((line) => line.trim().length > 0)
  return (firstLine ?? '').trim().slice(0, 120)
}

export function probeCodexBinary(
  binaryPath: string,
  timeoutMs = 5000
): Promise<string | null> {
  return new Promise((resolvePromise) => {
    let settled = false
    let output = ''
    const child = spawn(binaryPath, ['--version'], {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })

    const finish = (version: string | null): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      resolvePromise(version)
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(null)
    }, timeoutMs)
    timer.unref?.()

    const collect = (chunk: Buffer): void => {
      if (output.length < 16_384) {
        output += chunk.toString('utf8').slice(0, 16_384 - output.length)
      }
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.once('error', () => finish(null))
    child.once('exit', (code) => {
      if (code !== 0) {
        finish(null)
        return
      }
      const version = parseVersion(output)
      finish(version || 'unknown')
    })
  })
}

export async function resolveCodexBinary(
  preferredPath?: string
): Promise<ResolvedCodexBinary | null> {
  const home = homedir()
  const knownLocations = [
    '/opt/homebrew/bin/codex',
    '/usr/local/bin/codex',
    join(home, '.local', 'bin', 'codex'),
    join(home, '.cargo', 'bin', 'codex'),
    ...(process.platform === 'win32'
      ? [join(home, 'AppData', 'Roaming', 'npm', 'codex.cmd'), join(home, '.local', 'bin', 'codex.exe')]
      : [])
  ]
  const candidates = [
    preferredPath,
    process.env.CODEX_BINARY,
    ...findExecutablesOnPath('codex'),
    ...knownLocations
  ]
    .map((candidate) => candidate?.trim())
    .filter((candidate): candidate is string => Boolean(candidate))

  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (seen.has(candidate)) {
      continue
    }
    seen.add(candidate)
    if (!(await isExecutableFile(candidate))) {
      continue
    }
    const version = await probeCodexBinary(candidate)
    if (version) {
      return { path: candidate, version }
    }
  }
  return null
}
