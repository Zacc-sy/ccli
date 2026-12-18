import { useEffect, useRef, useState, type JSX } from 'react'
import {
  Brain,
  Check,
  Clock3,
  Copy,
  ListTodo,
  Loader2,
  User
} from 'lucide-react'
import type { UiItemState } from '../lib/thread-state'
import { textFromUserContent } from '../lib/thread-state'
import { Markdown } from './Markdown'
import { ToolCard } from './ToolCards'
import { LocalImageThumb } from './LocalImageThumb'

function stringParts(value: unknown): string[] {
  if (typeof value === 'string') return value ? [value] : []
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
}

function AgentCopyButton({ text }: { text: string }): JSX.Element {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const handleCopy = async (): Promise<void> => {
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
      className="message-copy-button"
      onClick={() => void handleCopy()}
      aria-label={copied ? '已复制回复' : '复制回复'}
      title={copied ? '已复制' : '复制回复'}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  )
}

function UserMessage({ item }: { item: UiItemState }): JSX.Element {
  const contentParts = Array.isArray(item.content)
    ? (item.content as Array<Record<string, unknown>>)
    : []
  const content = Array.isArray(item.content) ? textFromUserContent(item.content) : ''
  const fallback = typeof item.content === 'string' ? item.content : ''
  const images = contentParts.filter(
    (part) => part && part.type === 'localImage' && typeof part.path === 'string'
  )
  const text = content || fallback || (images.length === 0 ? '（空消息）' : '')
  const pending = item._local === true && item._streaming === true
  return (
    <div className="message message-user">
      <div className="message-body">
        <div className="user-bubble">
          {images.length > 0 ? (
            <div className="user-attachments">
              {images.map((image, index) => (
                <div className="user-attachment" key={`${String(image.path)}-${index}`}>
                  <LocalImageThumb path={String(image.path)} />
                </div>
              ))}
            </div>
          ) : null}
          {text ? <div className="user-message-text">{text}</div> : null}
          {pending ? (
            <div className="message-pending" aria-label="正在发送">
              <Clock3 size={12} />
              <span>发送中</span>
            </div>
          ) : null}
        </div>
      </div>
      <div className="message-avatar user-avatar" aria-hidden="true">
        <User size={15} />
      </div>
    </div>
  )
}

function AgentMessage({ item }: { item: UiItemState }): JSX.Element {
  const text = typeof item.text === 'string' ? item.text : ''
  const streaming = item._streaming === true
  return (
    <div className="message message-assistant">
      <div className="message-avatar assistant-avatar" aria-hidden="true">
        <img src="./icon.png" alt="" />
      </div>
      <div className="message-body">
        {text ? (
          <>
            <Markdown>{text}</Markdown>
            <div className="message-toolbar">
              {streaming ? (
                <span className="message-streaming">
                  <Loader2 size={12} className="spin" />
                  正在生成
                </span>
              ) : (
                <AgentCopyButton text={text} />
              )}
            </div>
          </>
        ) : (
          <div className="assistant-placeholder">
            <Loader2 size={14} className="spin" />
            <span>正在组织回复…</span>
          </div>
        )}
      </div>
    </div>
  )
}

function ReasoningCard({ item }: { item: UiItemState }): JSX.Element {
  const summaries = stringParts(item.summary)
  const contents = stringParts(item.content)
  const streaming = item._streaming === true
  const preview = summaries[0] || contents[0] || (streaming ? '正在思考…' : '思考过程')
  return (
    <details className="reasoning-card" open={streaming || undefined}>
      <summary className="reasoning-summary">
        <span className="reasoning-icon">
          <Brain size={15} />
        </span>
        <span className="reasoning-heading">
          <span className="reasoning-title">思考过程</span>
          <span className="reasoning-preview">{preview.replace(/\s+/g, ' ').slice(0, 120)}</span>
        </span>
        {streaming ? <Loader2 size={14} className="spin reasoning-spinner" /> : null}
      </summary>
      <div className="reasoning-body">
        {summaries.length > 0 ? (
          <div className="reasoning-section">
            {summaries.map((part, index) => (
              <div className="reasoning-paragraph" key={`summary-${index}`}>
                <Markdown>{part}</Markdown>
              </div>
            ))}
          </div>
        ) : null}
        {contents.length > 0 ? (
          <details className="reasoning-raw" open={summaries.length === 0 || undefined}>
            <summary>{summaries.length > 0 ? '展开完整思考' : '思考内容'}</summary>
            <div className="reasoning-section">
              {contents.map((part, index) => (
                <div className="reasoning-paragraph" key={`content-${index}`}>
                  <Markdown>{part}</Markdown>
                </div>
              ))}
            </div>
          </details>
        ) : null}
        {summaries.length === 0 && contents.length === 0 ? (
          <div className="reasoning-empty">{streaming ? '正在思考…' : '没有可显示的思考内容'}</div>
        ) : null}
      </div>
    </details>
  )
}

function PlanItem({ item }: { item: UiItemState }): JSX.Element {
  const text = typeof item.text === 'string' ? item.text : ''
  return (
    <div className="plan-item-card">
      <div className="plan-item-header">
        <ListTodo size={15} />
        <span>计划</span>
        {item._streaming ? <Loader2 size={13} className="spin" /> : null}
      </div>
      {text ? <Markdown>{text}</Markdown> : <div className="tool-empty">正在生成计划…</div>}
    </div>
  )
}

export function MessageItem({ item }: { item: UiItemState }): JSX.Element | null {
  switch (item.type) {
    case 'userMessage':
      return <UserMessage item={item} />
    case 'agentMessage':
      return <AgentMessage item={item} />
    case 'reasoning':
      return <ReasoningCard item={item} />
    case 'plan':
      return <PlanItem item={item} />
    default:
      return <ToolCard item={item} />
  }
}
