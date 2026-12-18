import { describe, expect, it, vi } from 'vitest'
import { resolveCodexBinary } from '../src/main/codex-binary'
import { CodexClient } from '../src/main/codex-client'

// Opt-in smoke test against a locally installed Codex CLI:
//   CODEX_SMOKE=1 npm run test:codex
const describeSmoke = process.env.CODEX_SMOKE === '1' ? describe : describe.skip

describeSmoke('codex app-server smoke', () => {
  it(
    'starts, initializes and lists models',
    async () => {
      const resolved = await resolveCodexBinary()
      expect(resolved).not.toBeNull()
      if (!resolved) return

      const onNotification = vi.fn()
      const client = new CodexClient({
        binaryPath: resolved.path,
        version: resolved.version,
        handlers: { onNotification }
      })

      try {
        const status = await client.start()
        expect(status.state).toBe('connected')
        const response = await client.request<{ data?: unknown[] }>('model/list', { limit: 5 })
        expect(Array.isArray(response?.data)).toBe(true)
      } finally {
        await client.stop()
      }
    },
    30_000
  )
})
