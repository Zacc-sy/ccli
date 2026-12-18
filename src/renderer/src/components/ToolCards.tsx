import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import {
  Bot,
  Check,
  CheckCircle2,
  CircleAlert,
  CircleX,
  Clock,
  Copy,
  ExternalLink,
  FileDiff,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plug,
  Terminal,
  Wrench
} from 'lucide-react'
import type { UiItemState } from '../lib/thread-state'
import { describeCommandActions, getCommandText } from '../lib/approval-ui'
import { formatBytes, formatDuration } from '../lib/format'
import { DiffView } from './DiffView'
import { LocalImageThumb } from './LocalImageThumb'

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function prettyJson(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

function limitText(text: string, maxLength = 36_000): string {
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength)}\n… 内容过长，已截断显示`
}

function statusMeta(status: unknown): { label: string; tone: 'running' | 'success' | 'danger' | 'muted' | 'warning' } | null {
  if (typeof status !== 'string' || !status) return null
  const normalized = status.toLowerCase()
  if (normalized === 'inprogress' || normalized === 'running') return { label: '运行中', tone: 'running' }
  if (normalized === 'completed' || normalized === 'success' || normalized === 'succeeded') {
    return { label: '已完成', tone: 'success' }
  }
  if (normalized === 'failed' || normalized === 'error') return { label: '失败', tone: 'danger' }
  if (normalized === 'declined' || normalized === 'rejected') return { label: '已拒绝', tone: 'warning' }
  if (normalized === 'interrupted' || normalized === 'cancelled' || normalized === 'canceled') {
    return { label: '已中断', tone: 'muted' }
  }
  return { label: status, tone: 'muted' }
}

function StatusPill({ status }: { status: unknown }): JSX.Element | null {
  const meta = statusMeta(status)
  if (!meta) return null
  return (
    <span className={`status-pill status-${meta.tone}`}>
      {meta.tone === 'running' ? <Loader2 size={11} className="spin" /> : null}
      {meta.label}
    </span>
  )
}

function CopyMiniButton({ text, label = '复制' }: { text: string; label?: string }): JSX.Element {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const onCopy = async (): Promise<void> => {
    if (!text) return
    try {
      await window.ccli.copyText(text)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      className="icon-button subtle small"
      onClick={() => void onCopy()}
      title={copied ? '已复制' : label}
      aria-label={copied ? '已复制' : label}
      disabled={!text}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  )
}

interface ToolShellProps {
  icon: ReactNode
  title: string
  subtitle?: string
  status?: unknown
  meta?: string
  defaultOpen?: boolean
  children: ReactNode
  tone?: 'danger' | 'normal'
}

function ToolShell({
  icon,
  title,
  subtitle,
  status,
  meta,
  defaultOpen = false,
  children,
  tone = 'normal'
}: ToolShellProps): JSX.Element {
  const detailsRef = useRef<HTMLDetailsElement | null>(null)

  useEffect(() => {
    if (detailsRef.current) {
      detailsRef.current.open = defaultOpen
    }
  }, [defaultOpen])

  return (
    <details ref={detailsRef} className={`tool-card tool-${tone}`}>
      <summary className="tool-card-summary">
        <span className="tool-card-icon">{icon}</span>
        <span className="tool-card-heading">
          <span className="tool-card-title">{title}</span>
          {subtitle ? <span className="tool-card-subtitle">{subtitle}</span> : null}
        </span>
        <span className="tool-card-trailing">
          {meta ? <span className="tool-card-meta">{meta}</span> : null}
          <StatusPill status={status} />
        </span>
      </summary>
      <div className="tool-card-body">{children}</div>
    </details>
  )
}

function KeyValueBlock({ label, value }: { label: string; value: unknown }): JSX.Element | null {
  const text = limitText(prettyJson(value))
  if (!text) return null
  return (
    <div className="tool-kv">
      <div className="tool-kv-header">
        <span>{label}</span>
        <CopyMiniButton text={text} />
      </div>
      <pre className="tool-json">{text}</pre>
    </div>
  )
}

interface NormalizedChange {
  path: string
  kind: 'add' | 'delete' | 'update' | 'unknown'
  diff: string
  movePath?: string
}

function normalizeChanges(raw: unknown): NormalizedChange[] {
  if (!Array.isArray(raw)) return []
  const changes: NormalizedChange[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const rawKind = entry.kind
    let kind: NormalizedChange['kind'] = 'unknown'
    let movePath: string | undefined
    if (typeof rawKind === 'string') {
      if (rawKind === 'add' || rawKind === 'delete' || rawKind === 'update') kind = rawKind
    } else if (isRecord(rawKind)) {
      if (rawKind.type === 'add' || rawKind.type === 'delete' || rawKind.type === 'update') {
        kind = rawKind.type
      }
      if (typeof rawKind.move_path === 'string') movePath = rawKind.move_path
    }
    changes.push({
      path: asString(entry.path, '(未知文件)'),
      kind,
      diff: asString(entry.diff),
      ...(movePath ? { movePath } : {})
    })
  }
  return changes
}

function changeKindLabel(kind: NormalizedChange['kind']): string {
  if (kind === 'add') return '新增'
  if (kind === 'delete') return '删除'
  if (kind === 'update') return '修改'
  return '变更'
}

function CommandCard({ item }: { item: UiItemState }): JSX.Element {
  const command = getCommandText(item) || asString(item.command, '(空命令)')
  const output = asString(item.aggregatedOutput) || asString(item.output)
  const cwd = asString(item.cwd)
  const exitCode = asNumber(item.exitCode)
  const duration = formatDuration(item.durationMs)
  const actions = describeCommandActions(item)
  const failed = item.status === 'failed' || (exitCode !== null && exitCode !== 0)
  const metaParts = [duration, exitCode !== null ? `退出码 ${exitCode}` : ''].filter(Boolean)
  return (
    <ToolShell
      icon={<Terminal size={15} />}
      title="终端命令"
      subtitle={cwd || undefined}
      status={item.status}
      meta={metaParts.join(' · ')}
      defaultOpen={Boolean(item._streaming) || failed}
      tone={failed ? 'danger' : 'normal'}
    >
      <div className="command-block">
        <div className="command-block-header">
          <span>命令</span>
          <CopyMiniButton text={command} label="复制命令" />
        </div>
        <pre className="command-text"><span className="command-prompt">$</span> {command}</pre>
      </div>
      {actions.length > 0 ? (
        <div className="command-actions">
          {actions.map((action, index) => (
            <span key={`${index}-${action}`} className="command-action-chip">{action}</span>
          ))}
        </div>
      ) : null}
      {output ? (
        <div className="command-block">
          <div className="command-block-header">
            <span>输出</span>
            <CopyMiniButton text={output} label="复制输出" />
          </div>
          <pre className="command-output">{limitText(output)}</pre>
        </div>
      ) : (
        <div className="tool-empty">{item._streaming ? '等待命令输出…' : '没有命令输出'}</div>
      )}
    </ToolShell>
  )
}

function FileChangeCard({ item }: { item: UiItemState }): JSX.Element {
  const changes = normalizeChanges(item.changes)
  const output = asString(item.output)
  const failed = item.status === 'failed'
  const subtitle = changes.length > 0
    ? `${changes.length} 个文件`
    : typeof item.id === 'string' ? `变更 ${item.id.slice(0, 8)}` : undefined
  return (
    <ToolShell
      icon={<FileDiff size={15} />}
      title="文件修改"
      subtitle={subtitle}
      status={item.status}
      defaultOpen={Boolean(item._streaming) || failed}
      tone={failed ? 'danger' : 'normal'}
    >
      {changes.length > 0 ? (
        <div className="file-change-list">
          {changes.map((change, index) => (
            <div className="file-change-entry" key={`${index}-${change.path}`}>
              <div className="file-change-header">
                <span className={`change-kind change-kind-${change.kind}`}>{changeKindLabel(change.kind)}</span>
                <code className="file-path" title={change.path}>{change.path}</code>
                {change.movePath ? <span className="move-path">→ {change.movePath}</span> : null}
              </div>
              <DiffView diff={change.diff} kind={change.kind} emptyText="该文件没有可显示的差异内容" />
            </div>
          ))}
        </div>
      ) : output ? (
        <pre className="tool-json">{limitText(output)}</pre>
      ) : (
        <div className="tool-empty">{item._streaming ? '正在生成修改…' : '没有文件差异明细'}</div>
      )}
    </ToolShell>
  )
}

function McpToolCard({ item }: { item: UiItemState }): JSX.Element {
  const server = asString(item.server)
  const tool = asString(item.tool, 'MCP 工具')
  const progress = Array.isArray(item.progress)
    ? item.progress.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    : []
  const errorText = prettyJson(item.error)
  return (
    <ToolShell
      icon={<Plug size={15} />}
      title={`${server ? `${server} · ` : ''}${tool}`}
      subtitle="MCP 工具调用"
      status={item.status}
      meta={formatDuration(item.durationMs)}
      defaultOpen={Boolean(item._streaming) || Boolean(errorText)}
      tone={errorText ? 'danger' : 'normal'}
    >
      {progress.length > 0 ? (
        <div className="tool-progress-list">
          {progress.map((line, index) => (
            <div key={`${index}-${line}`} className="tool-progress-line">{line}</div>
          ))}
        </div>
      ) : null}
      <KeyValueBlock label="参数" value={item.arguments} />
      {errorText ? (
        <div className="tool-error-box">
          <CircleAlert size={15} />
          <pre>{limitText(errorText)}</pre>
        </div>
      ) : null}
      <KeyValueBlock label="返回结果" value={item.result} />
      {!item.arguments && !item.result && !errorText && progress.length === 0 ? (
        <div className="tool-empty">{item._streaming ? 'MCP 工具正在运行…' : '没有返回明细'}</div>
      ) : null}
    </ToolShell>
  )
}

function WebSearchCard({ item }: { item: UiItemState }): JSX.Element {
  const query = asString(item.query, '网络搜索')
  const results = Array.isArray(item.results) ? item.results : []
  return (
    <ToolShell
      icon={<Globe size={15} />}
      title="网络搜索"
      subtitle={query}
      status={item._streaming ? 'inProgress' : 'completed'}
      defaultOpen={Boolean(item._streaming)}
    >
      {results.length > 0 ? (
        <div className="web-results">
          {results.map((result, index) => {
            if (typeof result === 'string') {
              return <div className="web-result" key={`${index}-${result}`}>{result}</div>
            }
            if (!isRecord(result)) return null
            const title = asString(result.title) || asString(result.url) || `结果 ${index + 1}`
            const url = asString(result.url)
            const snippet = asString(result.snippet) || asString(result.description) || asString(result.text)
            const clickable = /^https?:\/\//i.test(url)
            return (
              <div className="web-result" key={`${index}-${title}`}>
                <div className="web-result-title">
                  {clickable ? (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void window.ccli.openExternal(url).catch(() => undefined)}
                    >
                      {title}
                      <ExternalLink size={12} />
                    </button>
                  ) : (
                    <span>{title}</span>
                  )}
                </div>
                {snippet ? <p>{snippet}</p> : null}
                {url && !clickable ? <div className="web-result-url">{url}</div> : null}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="tool-empty">{item._streaming ? '正在搜索…' : '没有搜索结果'}</div>
      )}
    </ToolShell>
  )
}

function ImageCard({ item }: { item: UiItemState }): JSX.Element {
  if (item.type === 'imageView') {
    const path = asString(item.path)
    const renderable = /\.(png|jpe?g|gif|webp)$/i.test(path)
    return (
      <ToolShell icon={<ImageIcon size={15} />} title="查看图片" subtitle={path || undefined}>
        {renderable ? (
          <div className="tool-image">
            <LocalImageThumb path={path} />
          </div>
        ) : (
          <div className="tool-empty">已查看：{path || '未知路径'}</div>
        )}
      </ToolShell>
    )
  }
  const prompt = asString(item.revisedPrompt)
  const savedPath = asString(item.savedPath)
  const failure = prettyJson(item.failure)
  const renderable = /\.(png|jpe?g|gif|webp)$/i.test(savedPath)
  return (
    <ToolShell
      icon={<ImageIcon size={15} />}
      title="图像生成"
      subtitle={savedPath || undefined}
      status={item.status}
      defaultOpen={Boolean(failure)}
      tone={failure ? 'danger' : 'normal'}
    >
      {prompt ? <div className="tool-note">{prompt}</div> : null}
      {savedPath ? (
        renderable ? (
          <div className="tool-image">
            <LocalImageThumb path={savedPath} />
            <div className="tool-empty">已保存到：{savedPath}</div>
          </div>
        ) : (
          <div className="tool-empty">已保存到：{savedPath}</div>
        )
      ) : null}
      {failure ? <div className="tool-error-box"><CircleAlert size={15} /><pre>{failure}</pre></div> : null}
      {!prompt && !savedPath && !failure ? <div className="tool-empty">没有图像明细</div> : null}
    </ToolShell>
  )
}

function GenericToolCard({ item }: { item: UiItemState }): JSX.Element {
  const status = item.status
  const success = item.success
  const effectiveStatus = typeof status === 'string'
    ? status
    : typeof success === 'boolean'
      ? success ? 'completed' : 'failed'
      : undefined
  const subtitle = typeof item.namespace === 'string' && typeof item.tool === 'string'
    ? `${item.namespace}.${item.tool}`
    : asString(item.tool) || item.type
  const { id: _id, type: _type, _streaming: _streaming, _local: _local, ...payload } = item
  const payloadText = prettyJson(payload)
  const icon = item.type === 'dynamicToolCall' || item.type === 'collabAgentToolCall' || item.type === 'subAgentActivity'
    ? <Bot size={15} />
    : <Wrench size={15} />
  const titleMap: Record<string, string> = {
    dynamicToolCall: '工具调用',
    collabAgentToolCall: '代理协作',
    subAgentActivity: '子代理活动',
    hookPrompt: 'Hook 提示',
    functionCallOutput: '函数输出',
    enteredReviewMode: '进入审查模式',
    exitedReviewMode: '退出审查模式'
  }
  return (
    <ToolShell
      icon={icon}
      title={titleMap[item.type] ?? item.type}
      subtitle={subtitle}
      status={effectiveStatus}
      meta={formatDuration(item.durationMs)}
      defaultOpen={Boolean(item._streaming)}
    >
      {payloadText ? <pre className="tool-json">{limitText(payloadText)}</pre> : <div className="tool-empty">没有附加信息</div>}
    </ToolShell>
  )
}

export function ToolCard({ item }: { item: UiItemState }): JSX.Element | null {
  switch (item.type) {
    case 'commandExecution':
      return <CommandCard item={item} />
    case 'fileChange':
      return <FileChangeCard item={item} />
    case 'mcpToolCall':
      return <McpToolCard item={item} />
    case 'webSearch':
      return <WebSearchCard item={item} />
    case 'imageGeneration':
    case 'imageView':
      return <ImageCard item={item} />
    case 'contextCompaction':
      return (
        <div className="inline-event">
          <Layers size={14} />
          <span>上下文已压缩</span>
        </div>
      )
    case 'sleep': {
      const duration = asNumber(item.durationMs)
      return (
        <div className="inline-event">
          <Clock size={14} />
          <span>等待{duration ? ` ${formatDuration(duration)}` : ''}</span>
        </div>
      )
    }
    case 'dynamicToolCall':
    case 'collabAgentToolCall':
    case 'subAgentActivity':
    case 'hookPrompt':
    case 'functionCallOutput':
    case 'enteredReviewMode':
    case 'exitedReviewMode':
      return <GenericToolCard item={item} />
    default: {
      const { id: _id, type: _type, ...payload } = item
      const text = prettyJson(payload)
      return (
        <ToolShell icon={<Wrench size={15} />} title={item.type || '未知事件'} subtitle={formatBytes(text.length)}>
          <pre className="tool-json">{limitText(text || '没有附加信息')}</pre>
        </ToolShell>
      )
    }
  }
}

