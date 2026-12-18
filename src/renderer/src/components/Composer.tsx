import { useEffect, useRef, type JSX, type KeyboardEvent } from 'react'
import { Loader2, Send, Square } from 'lucide-react'

interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  busy: boolean
  connected: boolean
  switching: boolean
  submitting: boolean
  stopping: boolean
  modelLabel: string
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
  connected,
  switching,
  submitting,
  stopping,
  modelLabel
}: ComposerProps): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const composingRef = useRef(false)

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, 26), 220)
    textarea.style.height = `${nextHeight}px`
    textarea.style.overflowY = textarea.scrollHeight > 220 ? 'auto' : 'hidden'
  }, [value])

  const inputDisabled = switching || submitting || stopping
  const canSend = connected && !inputDisabled && value.trim().length > 0
  const placeholder = switching
    ? '正在载入会话…'
    : !connected
      ? 'Codex 尚未连接，可先输入内容，连接后再发送…'
      : busy
        ? '继续补充要求，Codex 会在当前任务中处理…'
        : '输入消息，描述你想让 Codex 完成的任务…'

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (
      event.nativeEvent.isComposing ||
      composingRef.current ||
      event.keyCode === 229
    ) {
      return
    }
    event.preventDefault()
    if (canSend) onSend()
  }

  return (
    <div className={`composer-shell ${busy ? 'is-busy' : ''}`}>
      <div className="composer-input-row">
        <textarea
          ref={textareaRef}
          className="composer-textarea"
          value={value}
          rows={1}
          aria-label="消息内容"
          placeholder={placeholder}
          disabled={inputDisabled}
          spellCheck
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
        />
        <div className="composer-actions">
          {busy ? (
            <button
              type="button"
              className="composer-stop-button"
              onClick={onStop}
              disabled={!connected || stopping || submitting || switching}
              aria-label={stopping ? '正在停止任务' : '停止任务'}
              title={stopping ? '正在停止任务…' : '停止当前任务'}
            >
              {stopping ? <Loader2 size={16} className="spin" /> : <Square size={14} fill="currentColor" />}
            </button>
          ) : null}
          <button
            type="button"
            className="composer-send-button"
            onClick={onSend}
            disabled={!canSend}
            aria-label={busy ? '发送补充指令' : '发送消息'}
            title={!connected ? 'Codex 尚未连接' : busy ? '追加到当前任务 (Enter)' : '发送 (Enter)'}
          >
            {submitting ? <Loader2 size={17} className="spin" /> : <Send size={16} />}
          </button>
        </div>
      </div>
      <div className="composer-footer">
        <div className="composer-hints">
          <span>
            <kbd>Enter</kbd> 发送
          </span>
          <span>
            <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行
          </span>
          {busy ? <span className="composer-busy-hint">将作为补充指令加入当前任务</span> : null}
        </div>
        <span className="composer-model" title={modelLabel}>{modelLabel}</span>
      </div>
    </div>
  )
}
