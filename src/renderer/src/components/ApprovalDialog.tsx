import { useMemo, useState, type JSX, type ReactNode } from 'react'
import {
  AlertTriangle,
  ExternalLink,
  FileDiff,
  FormInput,
  MessageSquare,
  ShieldCheck,
  Terminal,
  X
} from 'lucide-react'
import type { ServerRequest } from '@shared/protocol'
import {
  buildPermissionResult,
  decisionResult,
  getCommandText,
  getDecisionOptions,
  getLegacyFileChanges,
  initialFormValues,
  parseElicitationSchema,
  validateFormValues
} from '../lib/approval-ui'
import { findThreadItem, type UiThreadState } from '../lib/thread-state'
import { DiffView } from './DiffView'

type Params = Record<string, unknown>

interface ApprovalDialogProps {
  request: ServerRequest
  threadState: UiThreadState | null
  onRespond: (result: unknown) => void
  onReject: (message: string) => void
}

function isRecord(value: unknown): value is Params {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function prettyJson(value: unknown): string {
  if (value === undefined || value === null) return ''
  try {
    return JSON.stringify(value, null, 2) ?? ''
  } catch {
    return String(value)
  }
}

interface ChangeView {
  path: string
  kind: 'add' | 'delete' | 'update' | 'unknown'
  diff: string
  movePath?: string
}

function normalizeChanges(raw: unknown): ChangeView[] {
  if (!Array.isArray(raw)) return []
  const changes: ChangeView[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const rawKind = entry.kind
    let kind: ChangeView['kind'] = 'unknown'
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

function changeKindLabel(kind: ChangeView['kind']): string {
  if (kind === 'add') return '新增'
  if (kind === 'delete') return '删除'
  if (kind === 'update') return '修改'
  return '变更'
}

interface ApprovalFrameProps {
  icon: JSX.Element
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
}

function ApprovalFrame({ icon, title, subtitle, children, footer }: ApprovalFrameProps): JSX.Element {
  return (
    <div className="modal-overlay approval-overlay" role="presentation">
      <div className="modal-card approval-modal" role="dialog" aria-modal="true" aria-labelledby="approval-title">
        <header className="modal-header">
          <div className="approval-heading">
            <span className="approval-icon">{icon}</span>
            <div>
              <h2 id="approval-title" className="modal-title">{title}</h2>
              {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
            </div>
          </div>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-footer approval-footer">{footer}</footer> : null}
      </div>
    </div>
  )
}

function DecisionButton({
  label,
  tone,
  onClick
}: {
  label: string
  tone: 'primary' | 'secondary' | 'danger'
  onClick: () => void
}): JSX.Element {
  const className =
    tone === 'primary' ? 'button primary' : tone === 'danger' ? 'button danger' : 'button subtle'
  return (
    <button type="button" className={className} onClick={onClick}>
      {label}
    </button>
  )
}

function CommandApproval({
  params,
  onRespond,
  onReject
}: {
  params: Params
  onRespond: (result: unknown) => void
  onReject: (message: string) => void
}): JSX.Element {
  const command = getCommandText(params) || '（空命令）'
  const cwd = asString(params.cwd)
  const reason = asString(params.reason)
  const options = getDecisionOptions(params)
  return (
    <ApprovalFrame
      icon={<Terminal size={18} />}
      title="请求执行命令"
      subtitle={reason || 'Codex 需要你的批准才能运行该命令'}
      footer={
        <>
          {options.length === 0 ? (
            <DecisionButton label="拒绝" tone="danger" onClick={() => onReject('用户拒绝执行该命令')} />
          ) : (
            options.map((option) => (
              <DecisionButton
                key={option.value}
                label={option.label}
                tone={option.tone}
                onClick={() => onRespond({ decision: option.value })}
              />
            ))
          )}
        </>
      }
    >
      <div className="approval-command">
        <span className="command-prompt">$</span>
        <pre>{command}</pre>
      </div>
      {cwd ? (
        <div className="approval-meta">
          <span>工作目录</span>
          <code title={cwd}>{cwd}</code>
        </div>
      ) : null}
    </ApprovalFrame>
  )
}

function FileChangeApproval({
  params,
  threadState,
  onRespond
}: {
  params: Params
  threadState: UiThreadState | null
  onRespond: (result: unknown) => void
}): JSX.Element {
  const reason = asString(params.reason)
  const grantRoot = asString(params.grantRoot)
  const itemId = asString(params.itemId)
  const item = threadState && itemId ? findThreadItem(threadState, itemId) : null
  const changes = item ? normalizeChanges(item.changes) : []
  const options = getDecisionOptions(params)
  return (
    <ApprovalFrame
      icon={<FileDiff size={18} />}
      title="请求修改文件"
      subtitle={reason || 'Codex 需要你的批准才能写入文件'}
      footer={
        options.length === 0 ? (
          <DecisionButton label="拒绝" tone="danger" onClick={() => onRespond({ decision: 'decline' })} />
        ) : (
          options.map((option) => (
            <DecisionButton
              key={option.value}
              label={option.label}
              tone={option.tone}
              onClick={() => onRespond({ decision: option.value })}
            />
          ))
        )
      }
    >
      {grantRoot ? (
        <div className="approval-meta">
          <span>额外写入范围</span>
          <code title={grantRoot}>{grantRoot}</code>
        </div>
      ) : null}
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
      ) : (
        <div className="approval-empty">文件变更详情请查看上方对话中的文件修改卡片。</div>
      )}
    </ApprovalFrame>
  )
}

function PermissionsApproval({
  params,
  onRespond
}: {
  params: Params
  onRespond: (result: unknown) => void
}): JSX.Element {
  const reason = asString(params.reason)
  const permissions = isRecord(params.permissions) ? params.permissions : {}
  const network = prettyJson(permissions.network)
  const fileSystem = prettyJson(permissions.fileSystem)
  return (
    <ApprovalFrame
      icon={<ShieldCheck size={18} />}
      title="请求额外权限"
      subtitle={reason || 'Codex 请求授予本次任务之外的权限'}
      footer={
        <>
          <DecisionButton
            label="拒绝"
            tone="danger"
            onClick={() => onRespond(buildPermissionResult(params, 'decline'))}
          />
          <DecisionButton
            label="本次允许"
            tone="primary"
            onClick={() => onRespond(buildPermissionResult(params, 'turn'))}
          />
          <DecisionButton
            label="本会话允许"
            tone="secondary"
            onClick={() => onRespond(buildPermissionResult(params, 'session'))}
          />
        </>
      }
    >
      <div className="permission-grid">
        {network ? (
          <div className="permission-block">
            <div className="permission-block-title">网络访问</div>
            <pre>{network}</pre>
          </div>
        ) : null}
        {fileSystem ? (
          <div className="permission-block">
            <div className="permission-block-title">文件系统</div>
            <pre>{fileSystem}</pre>
          </div>
        ) : null}
        {!network && !fileSystem ? (
          <div className="approval-empty">该请求没有附加的权限明细。</div>
        ) : null}
      </div>
    </ApprovalFrame>
  )
}

interface QuestionView {
  id: string
  header: string
  question: string
  isOther: boolean
  isSecret: boolean
  options: Array<{ label: string; description: string }>
}

function UserInputApproval({
  params,
  onRespond,
  onReject
}: {
  params: Params
  onRespond: (result: unknown) => void
  onReject: (message: string) => void
}): JSX.Element {
  const questions = useMemo<QuestionView[]>(() => {
    if (!Array.isArray(params.questions)) return []
    const views: QuestionView[] = []
    for (const entry of params.questions) {
      if (!isRecord(entry) || typeof entry.id !== 'string') continue
      const rawOptions = Array.isArray(entry.options) ? entry.options : []
      views.push({
        id: entry.id,
        header: asString(entry.header, '问题'),
        question: asString(entry.question),
        isOther: entry.isOther === true,
        isSecret: entry.isSecret === true,
        options: rawOptions
          .filter(isRecord)
          .map((option) => ({
            label: asString(option.label),
            description: asString(option.description)
          }))
          .filter((option) => option.label.length > 0)
      })
    }
    return views
  }, [params.questions])

  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [otherText, setOtherText] = useState<Record<string, string>>({})

  const missing = questions.some((question) => {
    const value = answers[question.id] ?? ''
    const other = otherText[question.id] ?? ''
    return !value && !other.trim()
  })

  const submit = (): void => {
    const result: Record<string, { answers: string[] }> = {}
    for (const question of questions) {
      const other = (otherText[question.id] ?? '').trim()
      const value = other || (answers[question.id] ?? '')
      result[question.id] = { answers: [value] }
    }
    onRespond({ answers: result })
  }

  return (
    <ApprovalFrame
      icon={<MessageSquare size={18} />}
      title="Codex 需要你的输入"
      subtitle="回答后任务会继续执行"
      footer={
        <>
          <DecisionButton label="取消" tone="danger" onClick={() => onReject('用户取消了该请求')} />
          <button type="button" className="button primary" onClick={submit} disabled={missing}>
            提交回答
          </button>
        </>
      }
    >
      <div className="question-list">
        {questions.map((question) => (
          <div className="question-card" key={question.id}>
            <div className="question-header">
              <span className="question-badge">{question.header}</span>
              <span className="question-title">{question.question}</span>
            </div>
            {question.options.length > 0 ? (
              <div className="question-options" role="radiogroup" aria-label={question.question}>
                {question.options.map((option) => {
                  const active = answers[question.id] === option.label
                  return (
                    <button
                      key={option.label}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`question-option ${active ? 'is-active' : ''}`}
                      onClick={() =>
                        setAnswers((previous) => ({ ...previous, [question.id]: option.label }))
                      }
                    >
                      <span className="question-option-label">{option.label}</span>
                      {option.description ? (
                        <span className="question-option-description">{option.description}</span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ) : null}
            {question.options.length === 0 || question.isOther ? (
              <input
                className="text-input"
                type={question.isSecret ? 'password' : 'text'}
                value={otherText[question.id] ?? ''}
                onChange={(event) =>
                  setOtherText((previous) => ({ ...previous, [question.id]: event.target.value }))
                }
                placeholder={question.options.length > 0 ? '其他（可选）' : '请输入回答'}
                aria-label={question.question}
              />
            ) : null}
          </div>
        ))}
        {questions.length === 0 ? <div className="approval-empty">该请求没有可回答的问题。</div> : null}
      </div>
    </ApprovalFrame>
  )
}

function ElicitationApproval({
  params,
  onRespond
}: {
  params: Params
  onRespond: (result: unknown) => void
}): JSX.Element {
  const mode = asString(params.mode)
  const message = asString(params.message) || asString(params.description)
  const title = asString(params.title, 'MCP 服务器请求')
  const challenge = asString(params.challenge)
  const url = asString(params.url)
  const schema =
    mode === 'form' || mode === 'openai/form' || mode === 'openaiForm'
      ? params.requestedSchema
      : null

  const parsed = useMemo(() => parseElicitationSchema(schema), [schema])
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    parsed.ok ? initialFormValues(parsed.fields) : {}
  )
  const [error, setError] = useState('')

  const submit = (): void => {
    if (!parsed.ok) return
    const result = validateFormValues(parsed.fields, values)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError('')
    onRespond({ action: 'accept', content: result.content, _meta: null })
  }

  const decline = (): void => onRespond({ action: 'decline', content: null, _meta: null })
  const cancel = (): void => onRespond({ action: 'cancel', content: null, _meta: null })

  if (mode === 'url') {
    return (
      <ApprovalFrame
        icon={<ExternalLink size={18} />}
        title="MCP 请求打开链接"
        subtitle={message || title}
        footer={
          <>
            <DecisionButton label="拒绝" tone="danger" onClick={decline} />
            <button
              type="button"
              className="button subtle"
              onClick={() => void window.ccli.openExternal(url).catch(() => undefined)}
              disabled={!url}
            >
              <ExternalLink size={14} />
              打开链接
            </button>
            <button type="button" className="button primary" onClick={() => onRespond({ action: 'accept', content: null, _meta: null })}>
              允许
            </button>
          </>
        }
      >
        {url ? (
          <div className="approval-meta">
            <span>链接</span>
            <code title={url}>{url}</code>
          </div>
        ) : null}
      </ApprovalFrame>
    )
  }

  if (mode === 'openai/userVerification') {
    return (
      <ApprovalFrame
        icon={<AlertTriangle size={18} />}
        title="MCP 用户验证请求"
        subtitle={title}
        footer={
          <>
            <DecisionButton label="拒绝" tone="danger" onClick={decline} />
            <DecisionButton label="取消" tone="secondary" onClick={cancel} />
          </>
        }
      >
        {message ? <p className="approval-text">{message}</p> : null}
        {challenge ? <pre className="approval-command">{challenge}</pre> : null}
        <div className="approval-empty">当前客户端暂不支持自动接受用户验证请求。</div>
      </ApprovalFrame>
    )
  }

  if (mode === 'form' || mode === 'openai/form' || mode === 'openaiForm') {
    if (!parsed.ok) {
      return (
        <ApprovalFrame
          icon={<FormInput size={18} />}
          title="MCP 表单请求"
          subtitle={message || title}
          footer={
            <>
              <DecisionButton label="拒绝" tone="danger" onClick={decline} />
              <DecisionButton label="取消" tone="secondary" onClick={cancel} />
            </>
          }
        >
          <div className="approval-empty">{parsed.reason}</div>
        </ApprovalFrame>
      )
    }

    return (
      <ApprovalFrame
        icon={<FormInput size={18} />}
        title="MCP 表单请求"
        subtitle={message || title}
        footer={
          <>
            <DecisionButton label="拒绝" tone="danger" onClick={decline} />
            <DecisionButton label="取消" tone="secondary" onClick={cancel} />
            <button type="button" className="button primary" onClick={submit}>
              提交
            </button>
          </>
        }
      >
        <div className="form-grid">
          {parsed.fields.map((field) => (
            <div className="form-field" key={field.key}>
              <label className="form-label" htmlFor={`field-${field.key}`}>
                {field.label}
                {field.required ? <span className="form-required">*</span> : null}
              </label>
              {field.description ? <p className="form-help">{field.description}</p> : null}
              {field.type === 'boolean' ? (
                <label className="check-row">
                  <input
                    id={`field-${field.key}`}
                    type="checkbox"
                    checked={values[field.key] === true}
                    onChange={(event) =>
                      setValues((previous) => ({ ...previous, [field.key]: event.target.checked }))
                    }
                  />
                  <span>{field.label}</span>
                </label>
              ) : field.type === 'enum' ? (
                <select
                  id={`field-${field.key}`}
                  className="text-input"
                  value={String(values[field.key] ?? '')}
                  onChange={(event) =>
                    setValues((previous) => ({ ...previous, [field.key]: event.target.value }))
                  }
                >
                  <option value="">请选择</option>
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`field-${field.key}`}
                  className="text-input"
                  type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
                  value={String(values[field.key] ?? '')}
                  onChange={(event) =>
                    setValues((previous) => ({ ...previous, [field.key]: event.target.value }))
                  }
                />
              )}
            </div>
          ))}
        </div>
        {error ? <div className="approval-error">{error}</div> : null}
      </ApprovalFrame>
    )
  }

  return (
    <ApprovalFrame
      icon={<AlertTriangle size={18} />}
      title="不支持的 MCP 请求"
      subtitle={message || title}
      footer={
        <>
          <DecisionButton label="拒绝" tone="danger" onClick={decline} />
          <DecisionButton label="取消" tone="secondary" onClick={cancel} />
        </>
      }
    >
      <div className="approval-empty">当前客户端暂不支持该交互模式（{mode || '未知'}）。</div>
    </ApprovalFrame>
  )
}

function LegacyCommandApproval({
  params,
  onRespond
}: {
  params: Params
  onRespond: (result: unknown) => void
}): JSX.Element {
  const command = Array.isArray(params.command)
    ? params.command.filter((part): part is string => typeof part === 'string').join(' ')
    : asString(params.command, '（空命令）')
  const cwd = asString(params.cwd)
  const reason = asString(params.reason)
  const options = getDecisionOptions(params, true)
  return (
    <ApprovalFrame
      icon={<Terminal size={18} />}
      title="请求执行命令"
      subtitle={reason || 'Codex 需要你的批准才能运行该命令'}
      footer={
        options.map((option) => (
          <DecisionButton
            key={option.value}
            label={option.label}
            tone={option.tone}
            onClick={() => onRespond(decisionResult(option.value, true))}
          />
        ))
      }
    >
      <div className="approval-command">
        <span className="command-prompt">$</span>
        <pre>{command}</pre>
      </div>
      {cwd ? (
        <div className="approval-meta">
          <span>工作目录</span>
          <code title={cwd}>{cwd}</code>
        </div>
      ) : null}
    </ApprovalFrame>
  )
}

function LegacyPatchApproval({
  params,
  onRespond
}: {
  params: Params
  onRespond: (result: unknown) => void
}): JSX.Element {
  const changes = getLegacyFileChanges(params)
  const reason = asString(params.reason)
  const options = getDecisionOptions(params, true)
  return (
    <ApprovalFrame
      icon={<FileDiff size={18} />}
      title="请求应用文件修改"
      subtitle={reason || 'Codex 需要你的批准才能写入文件'}
      footer={
        options.map((option) => (
          <DecisionButton
            key={option.value}
            label={option.label}
            tone={option.tone}
            onClick={() => onRespond(decisionResult(option.value, true))}
          />
        ))
      }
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
      ) : (
        <div className="approval-empty">没有可显示的文件修改明细。</div>
      )}
    </ApprovalFrame>
  )
}

export function ApprovalDialog({
  request,
  threadState,
  onRespond,
  onReject
}: ApprovalDialogProps): JSX.Element {
  const params = request.params
  switch (request.method) {
    case 'item/commandExecution/requestApproval':
      return <CommandApproval params={params} onRespond={onRespond} onReject={onReject} />
    case 'item/fileChange/requestApproval':
      return <FileChangeApproval params={params} threadState={threadState} onRespond={onRespond} />
    case 'item/permissions/requestApproval':
      return <PermissionsApproval params={params} onRespond={onRespond} />
    case 'item/tool/requestUserInput':
      return <UserInputApproval params={params} onRespond={onRespond} onReject={onReject} />
    case 'mcpServer/elicitation/request':
      return <ElicitationApproval params={params} onRespond={onRespond} />
    case 'execCommandApproval':
      return <LegacyCommandApproval params={params} onRespond={onRespond} />
    case 'applyPatchApproval':
      return <LegacyPatchApproval params={params} onRespond={onRespond} />
    default:
      return (
        <ApprovalFrame
          icon={<X size={18} />}
          title="不支持的审批请求"
          subtitle={request.method}
          footer={
            <DecisionButton label="拒绝" tone="danger" onClick={() => onReject('当前客户端不支持该请求')} />
          }
        >
          <div className="approval-empty">该请求类型尚未支持，已安全拒绝。</div>
        </ApprovalFrame>
      )
  }
}
