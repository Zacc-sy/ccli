import { describe, expect, it } from 'vitest'
import { sanitizeSettings } from '../src/main/settings'

describe('sanitizeSettings', () => {
  it('returns safe defaults for missing values', () => {
    const result = sanitizeSettings({}, '/tmp/default')
    expect(result.lastCwd).toBe('/tmp/default')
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
    expect(result.projects).toEqual(['/tmp/a'])
    expect(result.archivedProjects).toEqual(['/tmp/b'])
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
