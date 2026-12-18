import { useEffect, useMemo, useRef, type JSX } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Cpu,
  FileDiff,
  FolderOpen,
  ListTodo,
  Loader2,
  RefreshCw
} from 'lucide-react'
import type { ApprovalPolicy, CodexModel, CodexStatus, SandboxMode } from '@shared/protocol'
import type { SessionConfig } from '../types'
import {
  isApprovalPolicy,
  isSandboxMode,
  effortOptionsForModel,
  normalizeEffortForModel,
  resolveModel,
  visibleModels
} from '../lib/model-config'
import {
  formatTokens,
  isThreadBusy,
  planStatusLabel,
  reasoningEffortLabel
} from '../lib/format'
import {
  getActiveTurn,
  getThreadTitle,
  type UiThreadState,
  type UiTurnState
} from '../lib/thread-state'
import { Composer } from './Composer'
import { DiffView } from './DiffView'
import { EmptyState } from './EmptyState'
import { MessageItem } from './MessageItem'

const DRAFT_ID = '__draft__'

const SANDBOX_OPTIONS: Array<{ value: SandboxMode; label: string }> = [
  { value: 'read-only', label: '只读' },
  { value: 'workspace-write', label: '工作区可写' },
  { value: 'danger-full-access', label: '完全访问' }
]

const APPROVAL_OPTIONS: Array<{ value: ApprovalPolicy; label: string }> = [
  { value: 'untrusted', label: '仅安全命令' },
  { value: 'on-request', label: '按需询问' },
  { value: 'never', label: '从不询问' }
]

interface ChatViewProps {
  threadState: UiThreadState
  config: SessionConfig
  models: CodexModel[]
  status: CodexStatus
  composerValue: string
  reconnecting: boolean
  switching: boolean
  submitting: boolean
  stopping: boolean
  onComposerChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onPrompt: (text: string) => void
  onReconnect: () => void
  onOpenSettings: () => void
  onConfigChange: (patch: Partial<SessionConfig>) => void
}

function planStepTone(status: string): 'done' | 'active' | 'pending' {
  if (status === 'completed' || status === 'done') return 'done'
  if (status === 'inProgress' || status === 'in_progress') return 'active'
  return 'pending'
}

function TurnView({
  turn,
  activeTurnId
}: {
  turn: UiTurnState
  activeTurnId: string | null
}): JSX.Element {
  const active = activeTurnId === turn.id
  const plan = Array.isArray(turn.plan) ? turn.plan : []

  return (
    <section className={`turn-group ${active ? 'is-active' : ''}`} aria-label="对话轮次">
      {turn.items.map((item) => (
        <MessageItem key={item.id} item={item} />
      ))}

      {plan.length > 0 || turn.planExplanation ? (
        <div className="turn-plan-card">
          <div className="turn-plan-header">
            <ListTodo size={15} />
            <span>执行计划</span>
          </div>
          {turn.planExplanation ? <p className="turn-plan-explanation">{turn.planExplanation}</p> : null}
          {plan.length > 0 ? (
            <ol className="turn-plan-list">
              {plan.map((step, index) => {
                const tone = planStepTone(step.status)
                return (
                  <li key={`${index}-${step.step}`} className={`turn-plan-step is-${tone}`}>
                    <span className="turn-plan-marker" aria-hidden="true">
                      {tone === 'done' ? (
                        <CheckCircle2 size={15} />
                      ) : tone === 'active' ? (
                        <Loader2 size={15} className="spin" />
                      ) : (
                        <Circle size={14} />
                      )}
                    </span>
                    <span className="turn-plan-text">{step.step}</span>
                    <span className="turn-plan-status">{planStatusLabel(step.status)}</span>
                  </li>
                )
              })}
            </ol>
          ) : null}
        </div>
      ) : null}

      {turn.diff ? (
        <details className="turn-diff-card">
          <summary>
            <FileDiff size={15} />
            <span>本轮代码变更</span>
          </summary>
          <div className="turn-diff-body">
            <DiffView diff={turn.diff} />
          </div>
        </details>
      ) : null}

      {turn.error ? (
        <div className="turn-error" role="alert">
          <AlertCircle size={16} />
          <div>
            <strong>本轮执行出错</strong>
            <p>{turn.error.message || 'Codex 返回了未知错误'}</p>
            {turn.error.additionalDetails ? <pre>{turn.error.additionalDetails}</pre> : null}
          </div>
        </div>
      ) : null}

      {active ? (
        <div className="turn-active-indicator" role="status">
          <Loader2 size={14} className="spin" />
          <span>Codex 正在处理…</span>
        </div>
      ) : null}

      {!active && turn.status === 'interrupted' && !turn.error ? (
        <div className="turn-muted-note">本轮任务已中断</div>
      ) : null}
      {!active && turn.status === 'failed' && !turn.error ? (
        <div className="turn-muted-note">本轮任务执行失败</div>
      ) : null}
    </section>
  )
}

export function ChatView({
  threadState,
  config,
  models,
  status,
  composerValue,
  reconnecting,
  switching,
  submitting,
  stopping,
  onComposerChange,
  onSend,
  onStop,
  onPrompt,
  onReconnect,
  onOpenSettings,
  onConfigChange
}: ChatViewProps): JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const connected = status.state === 'connected'
  const activeTurn = getActiveTurn(threadState)
  const busy = Boolean(activeTurn) || isThreadBusy(threadState.status)
  const isDraft = threadState.id === DRAFT_ID
  const title = getThreadTitle(threadState)

  const currentModel = useMemo(() => resolveModel(models, config.model), [models, config.model])
  const modelOptions = useMemo(() => {
    const visible = visibleModels(models)
    if (currentModel && !visible.some((model) => model.model === currentModel.model)) {
      return [...visible, currentModel]
    }
    return visible
  }, [models, currentModel])
  const effortOptions = useMemo(
    () => effortOptionsForModel(currentModel, config.effort),
    [currentModel, config.effort]
  )

  const modelDisplay = currentModel?.displayName || config.model || '默认模型'
  const effortDisplay = config.effort ? reasoningEffortLabel(config.effort) : ''
  const modelLabel = effortDisplay ? `${modelDisplay} · ${effortDisplay}` : modelDisplay
  const controlsDisabled = switching || submitting || stopping || !connected
  const hasSelectedModelOption = modelOptions.some((model) => model.model === config.model)
  const hasContent =
    threadState.notices.length > 0 ||
    threadState.turns.some(
      (turn) =>
        turn.items.length > 0 ||
        Boolean(turn.plan?.length) ||
        Boolean(turn.planExplanation) ||
        Boolean(turn.diff) ||
        Boolean(turn.error)
    )

  const usage = threadState.tokenUsage
  const totalUsage = usage?.total
  const contextWindow = usage?.modelContextWindow ?? null
  const usageTitle = totalUsage
    ? `输入 ${formatTokens(totalUsage.inputTokens)} · 输出 ${formatTokens(totalUsage.outputTokens)} · 缓存 ${formatTokens(totalUsage.cachedInputTokens)}`
    : 'Token 用量'

  const dangerAccess = config.sandbox === 'danger-full-access'
  const neverAsk = config.approval === 'never'

  const scrollToBottom = (): void => {
    const element = scrollRef.current
    if (!element) return
    element.scrollTop = element.scrollHeight
  }

  useEffect(() => {
    stickToBottomRef.current = true
    const frame = window.requestAnimationFrame(scrollToBottom)
    return () => window.cancelAnimationFrame(frame)
  }, [threadState.id])

  useEffect(() => {
    if (!stickToBottomRef.current) return
    const frame = window.requestAnimationFrame(scrollToBottom)
    return () => window.cancelAnimationFrame(frame)
  }, [threadState.turns, threadState.notices, threadState.activeTurnId])

  const handleScroll = (): void => {
    const element = scrollRef.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    stickToBottomRef.current = distance <= 96
  }

  const handleModelChange = (value: string): void => {
    const nextModel = resolveModel(models, value || null)
    onConfigChange({
      model: value || null,
      effort: normalizeEffortForModel(nextModel, config.effort)
    })
  }

  return (
    <main className="chat-view">
      <header className="chat-header">
        <div className="chat-header-main">
          <div className="chat-title-block">
            <div className="chat-title-line">
              <h1 className="chat-title" title={title}>{title}</h1>
              {isDraft ? <span className="draft-pill">草稿</span> : null}
            </div>
            <div className="chat-cwd" title={config.cwd || '未选择工作目录'}>
              <FolderOpen size={13} />
              <span>{config.cwd || '未选择工作目录'}</span>
            </div>
          </div>

          <div className="chat-header-actions">
            {totalUsage ? (
              <span className="token-chip" title={usageTitle}>
                <Cpu size={13} />
                {formatTokens(totalUsage.totalTokens)}
                {contextWindow ? ` / ${formatTokens(contextWindow)}` : ''}
              </span>
            ) : null}
            <button
              type="button"
              className="header-button"
              onClick={onReconnect}
              disabled={reconnecting || switching || submitting}
              title="重新连接 Codex CLI"
            >
              {reconnecting ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
              <span>{reconnecting ? '连接中' : '重连'}</span>
            </button>
          </div>
        </div>

        <div className="config-bar" aria-label="会话配置">
          <label className="config-control">
            <span>模型</span>
            <select
              aria-label="模型"
              value={config.model ?? ''}
              disabled={controlsDisabled}
              onChange={(event) => handleModelChange(event.target.value)}
            >
              {modelOptions.length === 0 && !config.model ? <option value="">默认模型</option> : null}
              {config.model && !hasSelectedModelOption ? (
                <option value={config.model}>{config.model}</option>
              ) : null}
              {modelOptions.map((model) => (
                <option key={model.id || model.model} value={model.model}>
                  {model.displayName || model.model}
                </option>
              ))}
            </select>
          </label>

          <label className="config-control">
            <span>推理强度</span>
            <select
              aria-label="推理强度"
              value={config.effort}
              disabled={controlsDisabled || effortOptions.length === 0}
              onChange={(event) => onConfigChange({ effort: event.target.value })}
            >
              {effortOptions.length === 0 ? (
                <option value={config.effort}>{config.effort ? reasoningEffortLabel(config.effort) : '默认'}</option>
              ) : (
                effortOptions.map((option) => (
                  <option key={option.value} value={option.value} title={option.description}>
                    {option.label}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="config-control">
            <span>沙箱</span>
            <select
              aria-label="沙箱模式"
              value={config.sandbox}
              disabled={controlsDisabled}
              onChange={(event) => {
                if (isSandboxMode(event.target.value)) onConfigChange({ sandbox: event.target.value })
              }}
            >
              {SANDBOX_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="config-control">
            <span>审批</span>
            <select
              aria-label="审批策略"
              value={config.approval}
              disabled={controlsDisabled}
              onChange={(event) => {
                if (isApprovalPolicy(event.target.value)) onConfigChange({ approval: event.target.value })
              }}
            >
              {APPROVAL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>

        {dangerAccess || neverAsk ? (
          <div className="config-warning" role="note">
            <AlertTriangle size={15} />
            <span>
              {dangerAccess && neverAsk
                ? '完全访问且从不询问：Codex 可在无确认的情况下运行命令并修改文件，请只在可信目录中使用。'
                : dangerAccess
                  ? '完全访问：Codex 可读写工作目录之外的文件，请谨慎使用。'
                  : '从不询问：审批策略为“从不询问”，敏感操作不会弹出确认。'}
            </span>
          </div>
        ) : null}
      </header>

      {!connected && hasContent ? (
        <div className="chat-connection-banner" role="alert">
          <AlertCircle size={16} />
          <div>
            <strong>{status.state === 'starting' ? '正在连接 Codex…' : 'Codex 连接已断开'}</strong>
            <span>{status.error || '恢复连接后可继续当前会话。'}</span>
          </div>
          <button
            type="button"
            className="button subtle small"
            onClick={onReconnect}
            disabled={reconnecting || status.state === 'starting'}
          >
            {reconnecting ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
            重新连接
          </button>
        </div>
      ) : null}

      <div className="messages-scroll" ref={scrollRef} onScroll={handleScroll}>
        <div className={`messages-inner ${hasContent ? '' : 'is-empty'}`}>
          {hasContent ? (
            <>
              {threadState.turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} activeTurnId={threadState.activeTurnId} />
              ))}

              {threadState.notices.map((notice) => (
                <div
                  key={notice.id}
                  className={`thread-notice notice-${notice.level}`}
                  role={notice.level === 'error' ? 'alert' : 'status'}
                >
                  <AlertCircle size={15} />
                  <span>
                    {notice.message}
                    {notice.willRetry ? '（稍后自动重试）' : ''}
                  </span>
                </div>
              ))}
            </>
          ) : (
            <EmptyState
              cwd={config.cwd}
              modelLabel={modelLabel}
              status={status}
              busy={busy}
              reconnecting={reconnecting}
              onPrompt={onPrompt}
              onReconnect={onReconnect}
              onOpenSettings={onOpenSettings}
            />
          )}
        </div>
      </div>

      <div className="composer-wrap">
        <Composer
          value={composerValue}
          onChange={onComposerChange}
          onSend={onSend}
          onStop={onStop}
          busy={busy}
          connected={connected}
          switching={switching}
          submitting={submitting}
          stopping={stopping}
          modelLabel={modelLabel}
        />
      </div>
    </main>
  )
}
