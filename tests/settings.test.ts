import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { sanitizeSettings } from '../src/main/settings'

describe('sanitizeSettings', () => {
  it('returns safe defaults for missing values', () => {
    const result = sanitizeSettings({}, '/tmp/default')
    expect(result.lastCwd).toBe(resolve('/tmp/default'))
    expect(result.projects).toEqual([])
    expect(result.archivedProjects).toEqual([])
  })

  it('keeps archived projects', () => {
    const result = sanitizeSettings(
      {
        projects: ['/tmp/a'],
        archivedProjects: ['/tmp/b', '/tmp/b', 'relative']
      },
      '/tmp/default'
    )
    expect(result.projects).toEqual([resolve('/tmp/a')])
    expect(result.archivedProjects).toEqual([resolve('/tmp/b')])
  })

  it('rejects non-absolute project paths', () => {
    const result = sanitizeSettings(
      {
        projects: ['relative/path'],
        archivedProjects: [123]
      },
      '/tmp/default'
    )
    expect(result.projects).toEqual([])
    expect(result.archivedProjects).toEqual([])
  })
})
