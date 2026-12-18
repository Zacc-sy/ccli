import { describe, expect, it } from 'vitest'
import {
  errorMessage,
  formatDuration,
  formatTokens,
  isThreadBusy,
  reasoningEffortLabel
} from '../src/renderer/src/lib/format'

describe('errorMessage', () => {
  it('strips Electron remote-method prefixes', () => {
    expect(
      errorMessage(new Error("Error invoking remote method 'ccli:rpc': Error: boom"))
    ).toBe('boom')
  })

  it('redacts bearer tokens and api keys', () => {
    const message = errorMessage('failed with Bearer abc.def.ghi and api_key=secret123')
    expect(message).not.toContain('abc.def.ghi')
    expect(message).not.toContain('secret123')
    expect(message).toContain('[redacted]')
  })

  it('falls back for empty errors', () => {
    expect(errorMessage('', 'fallback')).toBe('fallback')
  })
})

describe('formatDuration', () => {
  it('formats milliseconds, seconds and minutes', () => {
    expect(formatDuration(250)).toBe('250 ms')
    expect(formatDuration(1500)).toBe('1.5 秒')
    expect(formatDuration(65_000)).toBe('1 分 5 秒')
    expect(formatDuration(-1)).toBe('')
  })
})

describe('formatTokens', () => {
  it('formats raw, thousands and millions', () => {
    expect(formatTokens(999)).toBe('999')
    expect(formatTokens(1500)).toBe('1.5K')
    expect(formatTokens(2_500_000)).toBe('2.5M')
    expect(formatTokens(-5)).toBe('0')
  })
})

describe('isThreadBusy', () => {
  it('recognizes active statuses in string and object form', () => {
    expect(isThreadBusy('active')).toBe(true)
    expect(isThreadBusy({ type: 'inProgress' })).toBe(true)
    expect(isThreadBusy('idle')).toBe(false)
    expect(isThreadBusy(null)).toBe(false)
  })
})

describe('reasoningEffortLabel', () => {
  it('maps known efforts and passes through unknown ones', () => {
    expect(reasoningEffortLabel('low')).toBe('低')
    expect(reasoningEffortLabel('xhigh')).toBe('超高')
    expect(reasoningEffortLabel('custom')).toBe('custom')
  })
})
