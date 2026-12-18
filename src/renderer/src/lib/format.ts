export function errorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  let raw = fallback
  if (typeof error === 'string') {
    raw = error
  } else if (error instanceof Error && error.message) {
    raw = error.message
  } else if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) raw = message
  }
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^(?:Error:\s*)+/i, '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization)\s*[:=]\s*)[^\s"']+/gi, '$1[redacted]')
    .trim()
  return cleaned || fallback
}

export function toTimestampMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return Date.now()
  return value > 1e12 ? value : value * 1000
}

export function formatRelativeTime(value: unknown, now = Date.now()): string {
  const timestamp = toTimestampMs(value)
  const diff = Math.max(0, now - timestamp)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 45) return '刚刚'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${Math.max(1, minutes)} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} 天前`
  const date = new Date(timestamp)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return sameYear
    ? `${date.getMonth() + 1}月${date.getDate()}日`
    : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}

export function formatFullTime(value: unknown): string {
  const timestamp = toTimestampMs(value)
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(timestamp)
  } catch {
    return new Date(timestamp).toLocaleString()
  }
}

export function formatDuration(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return ''
  if (value < 1000) return `${Math.round(value)} ms`
  const seconds = value / 1000
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} 秒`
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = Math.round(seconds % 60)
  return `${minutes} 分 ${remainingSeconds} 秒`
}

export function formatTokens(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '0'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 100_000 ? 0 : 1)}K`
  return String(Math.round(value))
}

export function formatBytes(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '0 B'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

export function getBaseName(path: string): string {
  if (!path) return ''
  const trimmed = path.replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export function truncateMiddle(value: string, maxLength = 48): string {
  if (value.length <= maxLength) return value
  if (maxLength < 8) return `${value.slice(0, Math.max(1, maxLength - 1))}…`
  const head = Math.ceil((maxLength - 1) * 0.55)
  const tail = maxLength - 1 - head
  return `${value.slice(0, head)}…${value.slice(value.length - tail)}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function isThreadBusy(status: unknown): boolean {
  if (typeof status === 'string') {
    return status === 'active' || status === 'inProgress' || status === 'running'
  }
  if (status && typeof status === 'object' && !Array.isArray(status)) {
    const type = (status as Record<string, unknown>).type
    return type === 'active' || type === 'inProgress' || type === 'running'
  }
  return false
}

export function reasoningEffortLabel(effort: string): string {
  const labels: Record<string, string> = {
    minimal: '极简',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '超高',
    max: '最大'
  }
  return labels[effort] ?? effort
}

export function planStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: '待办',
    inProgress: '进行中',
    in_progress: '进行中',
    completed: '已完成',
    done: '已完成'
  }
  return labels[status] ?? status
}

