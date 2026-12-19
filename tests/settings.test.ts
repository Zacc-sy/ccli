import { describe, expect, it } from 'vitest'
import { sanitizeSettings } from '../src/main/settings'

describe('sanitizeSettings', () => {
  it('returns safe defaults for missing values', () => {
    const result = sanitizeSettings({}, '/tmp/default')
    expect(result.lastCwd).toBe('/tmp/default')
    expect(result.projects).toEqual([])
    expect(result.archivedProjects).toEqual([])
    expect(result.updateManifestUrl).toBe('')
  })

  it('keeps archived projects and update URL', () => {
    const result = sanitizeSettings(
      {
        projects: ['/tmp/a'],
        archivedProjects: ['/tmp/b', '/tmp/b', 'relative'],
        updateManifestUrl: 'https://example.com/update.json'
      },
      '/tmp/default'
    )
    expect(result.projects).toEqual(['/tmp/a'])
    expect(result.archivedProjects).toEqual(['/tmp/b'])
    expect(result.updateManifestUrl).toBe('https://example.com/update.json')
  })

  it('rejects non-absolute project paths and blank URLs', () => {
    const result = sanitizeSettings(
      {
        projects: ['relative/path'],
        archivedProjects: [123],
        updateManifestUrl: '   '
      },
      '/tmp/default'
    )
    expect(result.projects).toEqual([])
    expect(result.archivedProjects).toEqual([])
    expect(result.updateManifestUrl).toBe('')
  })
})
