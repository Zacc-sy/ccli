import { useEffect, useRef, type JSX } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Cpu,
  FileDiff,
  FolderOpen,
  ListTodo,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Target,
  Undo2
} from 'lucide-react'
import type {
  CodexModel,
  CodexStatus,
  ModelProviderSummary,
  SkillMetadata,
  ThreadGoalInfo
} from '@shared/protocol'
import type {
  ComposerAttachment,
  ComposerMention,
  ComposerSkill,
  ComposerTextAttachment,
  SessionConfig
} from '../types'
import { formatTokens, isThreadBusy, planStatusLabel } from '../lib/format'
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

interface ChatViewProps {
  threadState: UiThreadState
  goal: ThreadGoalInfo | null
  config: SessionConfig
  models: CodexModel[]
  providers: ModelProviderSummary[]
  providerCatalog: Record<string, CodexModel[]>
  status: CodexStatus
  composerValue: string
  attachments: ComposerAttachment[]
  skills: SkillMetadata[]
  selectedSkills: ComposerSkill[]
  mentionFiles: ComposerMention[]
  selectedMentions: ComposerMention[]
  textAttachments: ComposerTextAttachment[]
  reconnecting: boolean
  switching: boolean
  submitting: boolean
  stopping: boolean
  onComposerChange: (value: string) => void
  onAddAttachments: (items: Array<{ name: string; path: string }>) => void
  onRemoveAttachment: (id: string) => void
  onAddSkill: (skill: ComposerSkill) => void
  onRemoveSkill: (path: string) => void
  onAddMention: (mention: ComposerMention) => void
  onRemoveMention: (path: string) => void
  onAddTextAttachments: (items: Array<{
    name: string
    path: string
    text: string
    truncated: boolean
  }>) => void
  onRemoveTextAttachment: (id: string) => void
  onError: (message: string) => void
  onSetGoal: (objective: string) => void
  onReview: () => void
  onRevertTurn: (turnId: string) => void
  onSend: () => void
  onStop: () => void
  onReconnect: () => void
  onOpenSettings: () => void
  onConfigChange: (patch: Partial<SessionConfig>) => void
  onProviderChange: (providerId: string) => void
  projects: string[]
  onChooseCwd: () => void
  onSelectProject: (cwd: string) => void
}

function planStepTone(status: string): 'done' | 'active' | 'pending' {
  if (status === 'completed' || status === 'done') return 'done'
  if (status === 'inProgress' || status === 'in_progress') return 'active'
  return 'pending'
}

function TurnView({
  turn,
  activeTurnId,
  onRevert
}: {
  turn: UiTurnState
  activeTurnId: string | null
  onRevert: (turnId: string) => void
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
            <p>{turn.error.message || 'ccli 返回了未知错误'}</p>
            {turn.error.additionalDetails ? <pre>{turn.error.additionalDetails}</pre> : null}
          </div>
        </div>
      ) : null}

      {active ? (
        <div className="turn-active-indicator" role="status">
          <Loader2 size={14} className="spin" />
          <span>ccli 正在处理…</span>
        </div>
      ) : null}

      {!active && turn.status === 'interrupted' && !turn.error ? (
        <div className="turn-muted-note">本轮任务已中断</div>
      ) : null}
      {!active && turn.status === 'failed' && !turn.error ? (
        <div className="turn-muted-note">本轮任务执行失败</div>
      ) : null}
      {!active && turn.status !== 'inProgress' ? (
        <div className="turn-actions">
          <button
            type="button"
            className="turn-revert-button"
            onClick={() => onRevert(turn.id)}
            title="回滚到此轮之前（保留之前的对话）"
          >
            <Undo2 size={12} />
            <span>回滚到此轮</span>
          </button>
        </div>
      ) : null}
    </section>
  )
}

export function ChatView({
  threadState,
  goal,
  config,
  models,
  providers,
  providerCatalog,
  status,
  composerValue,
  attachments,
  skills,
  selectedSkills,
  mentionFiles,
  selectedMentions,
  textAttachments,
  reconnecting,
  switching,
  submitting,
  stopping,
  onComposerChange,
  onAddAttachments,
  onRemoveAttachment,
  onAddSkill,
  onRemoveSkill,
  onAddMention,
  onRemoveMention,
  onAddTextAttachments,
  onRemoveTextAttachment,
  onError,
  onSetGoal,
  onReview,
  onRevertTurn,
  onSend,
  onStop,
  onReconnect,
  onOpenSettings,
  onConfigChange,
  onProviderChange,
  projects,
  onChooseCwd,
  onSelectProject
}: ChatViewProps): JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const connected = status.state === 'connected'
  const activeTurn = getActiveTurn(threadState)
  const busy = Boolean(activeTurn) || isThreadBusy(threadState.status)
  const isDraft = threadState.id === DRAFT_ID
  const title = getThreadTitle(threadState)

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

  return (
    <main className="chat-view">
      {hasContent ? (
        <header className="thread-header">
          <div className="thread-header-main">
            <h1 className="thread-title" title={title}>{title}</h1>
            {isDraft ? <span className="draft-pill">草稿</span> : null}
            <span className="thread-cwd" title={config.cwd}>
              <FolderOpen size={12} />
              <span>{config.cwd}</span>
            </span>
          </div>
          <div className="thread-header-actions">
            {totalUsage ? (
              <span className="token-chip" title={usageTitle}>
                <Cpu size={12} />
                {formatTokens(totalUsage.totalTokens)}
                {contextWindow ? ` / ${formatTokens(contextWindow)}` : ''}
              </span>
            ) : null}
            <button
              type="button"
              className="icon-button"
              onClick={onReview}
              title="审查未提交改动"
              aria-label="审查未提交改动"
            >
              <ShieldCheck size={15} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onReconnect}
              disabled={reconnecting}
              title="重新连接 ccli"
              aria-label="重新连接 ccli"
            >
              {reconnecting ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
            </button>
          </div>
        </header>
      ) : null}

      {!isDraft ? (
        <div className="thread-goal-banner">
          <Target size={13} />
          {goal ? (
            <>
              <span className="thread-goal-text">{goal.objective}</span>
              <span className="thread-goal-status">{goal.status}</span>
              {goal.tokenBudget ? (
                <span className="thread-goal-usage">
                  {formatTokens(goal.tokensUsed)} / {formatTokens(goal.tokenBudget)}
                </span>
              ) : null}
            </>
          ) : (
            <span className="thread-goal-empty">未设置会话目标</span>
          )}
          <button
            type="button"
            className="thread-goal-edit"
            onClick={() => {
              const next = window.prompt('设置会话目标（留空清除）', goal?.objective ?? '')
              if (next === null) return
              onSetGoal(next)
            }}
          >
            {goal ? '编辑' : '设置目标'}
          </button>
        </div>
      ) : null}

      {!connected && hasContent ? (
        <div className="chat-connection-banner" role="alert">
          <AlertCircle size={15} />
          <div>
            <strong>{status.state === 'starting' ? '正在连接 ccli…' : 'ccli 连接已断开'}</strong>
            <span>{status.error || '恢复连接后可继续当前会话。'}</span>
          </div>
          <button
            type="button"
            className="button subtle small"
            onClick={onReconnect}
            disabled={reconnecting || status.state === 'starting'}
          >
            {reconnecting ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
            重新连接
          </button>
        </div>
      ) : null}

      <div className="messages-scroll" ref={scrollRef} onScroll={handleScroll}>
        <div className={`messages-inner ${hasContent ? '' : 'is-empty'}`}>
          {hasContent ? (
            <>
              {threadState.turns.map((turn) => (
                <TurnView
                  key={turn.id}
                  turn={turn}
                  activeTurnId={threadState.activeTurnId}
                  onRevert={onRevertTurn}
                />
              ))}

              {threadState.notices.map((notice) => (
                <div
                  key={notice.id}
                  className={`thread-notice notice-${notice.level}`}
                  role={notice.level === 'error' ? 'alert' : 'status'}
                >
                  <AlertCircle size={14} />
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
              status={status}
              reconnecting={reconnecting}
              onReconnect={onReconnect}
              onOpenSettings={onOpenSettings}
            />
          )}
        </div>
      </div>

      <Composer
        value={composerValue}
        attachments={attachments}
        skills={skills}
        selectedSkills={selectedSkills}
        mentionFiles={mentionFiles}
        selectedMentions={selectedMentions}
        textAttachments={textAttachments}
        onChange={onComposerChange}
        onSend={onSend}
        onStop={onStop}
        onAddAttachments={onAddAttachments}
        onRemoveAttachment={onRemoveAttachment}
        onAddSkill={onAddSkill}
        onRemoveSkill={onRemoveSkill}
        onAddMention={onAddMention}
        onRemoveMention={onRemoveMention}
        onAddTextAttachments={onAddTextAttachments}
        onRemoveTextAttachment={onRemoveTextAttachment}
        onError={onError}
        busy={busy}
        connected={connected}
        switching={switching}
        submitting={submitting}
        stopping={stopping}
        config={config}
        models={models}
        providers={providers}
        providerCatalog={providerCatalog}
        onConfigChange={onConfigChange}
        onProviderChange={onProviderChange}
        projects={projects}
        onChooseCwd={onChooseCwd}
        onSelectProject={onSelectProject}
      />
    </main>
  )
}
