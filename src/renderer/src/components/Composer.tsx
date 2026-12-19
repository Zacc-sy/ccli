import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronDown,
  Cpu,
  File,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Paperclip,
  Sparkles,
  Square,
  X
} from 'lucide-react'
import type { JSX, KeyboardEvent } from 'react'
import type { CodexModel, ModelProviderSummary, SkillMetadata } from '@shared/protocol'
import type {
  ComposerAttachment,
  ComposerMention,
  ComposerSkill,
  ComposerTextAttachment,
  SessionConfig
} from '../types'
import { getBaseName, reasoningEffortLabel } from '../lib/format'
import {
  effortOptionsForModel,
  normalizeEffortForModel,
  resolveModel,
  visibleModels
} from '../lib/model-config'
import { LocalImageThumb } from './LocalImageThumb'

interface ComposerProps {
  value: string
  attachments: ComposerAttachment[]
  skills: SkillMetadata[]
  selectedSkills: ComposerSkill[]
  mentionFiles: ComposerMention[]
  selectedMentions: ComposerMention[]
  textAttachments: ComposerTextAttachment[]
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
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
  busy: boolean
  connected: boolean
  switching: boolean
  submitting: boolean
  stopping: boolean
  config: SessionConfig
  models: CodexModel[]
  providers: ModelProviderSummary[]
  providerCatalog: Record<string, CodexModel[]>
  onConfigChange: (patch: Partial<SessionConfig>) => void
  onProviderChange: (providerId: string) => void
  projects: string[]
  onChooseCwd: () => void
  onSelectProject: (cwd: string) => void
}

const APPROVAL_OPTIONS: Array<{ value: SessionConfig['approval']; label: string }> = [
  { value: 'untrusted', label: '仅安全命令' },
  { value: 'on-request', label: '按需询问' },
  { value: 'never', label: '帮我批准' }
]

const SANDBOX_OPTIONS: Array<{ value: SessionConfig['sandbox']; label: string }> = [
  { value: 'read-only', label: '只读' },
  { value: 'workspace-write', label: '工作区可写' },
  { value: 'danger-full-access', label: '完全访问' }
]

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function Composer({
  value,
  attachments,
  skills,
  selectedSkills,
  mentionFiles,
  selectedMentions,
  textAttachments,
  onChange,
  onSend,
  onStop,
  onAddAttachments,
  onRemoveAttachment,
  onAddSkill,
  onRemoveSkill,
  onAddMention,
  onRemoveMention,
  onAddTextAttachments,
  onRemoveTextAttachment,
  onError,
  busy,
  connected,
  switching,
  submitting,
  stopping,
  config,
  models,
  providers,
  providerCatalog,
  onConfigChange,
  onProviderChange,
  projects,
  onChooseCwd,
  onSelectProject
}: ComposerProps): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const composingRef = useRef(false)
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, 26), 220)
    textarea.style.height = `${nextHeight}px`
    textarea.style.overflowY = textarea.scrollHeight > 220 ? 'auto' : 'hidden'
  }, [value])

  const providerId = config.modelProvider ?? 'openai'
  const provider = providers.find((entry) => entry.id === providerId)
  const providerName = provider?.name || (providerId === 'openai' ? 'OpenAI' : providerId)
  const isOpenAi = providerId === 'openai'

  const catalogModels = providerCatalog[providerId] ?? []
  const modelOptions =
    isOpenAi && catalogModels.length === 0 ? visibleModels(models) : catalogModels
  const currentModel =
    modelOptions.find((entry) => entry.model === config.model) ??
    resolveModel(modelOptions, config.model)
  if (currentModel && !modelOptions.some((model) => model.model === currentModel.model)) {
    modelOptions.push(currentModel)
  }

  const effortOptions = effortOptionsForModel(currentModel, config.effort)
  const modelDisplay = currentModel?.displayName || config.model || '未配置模型'
  const effortDisplay = config.effort ? reasoningEffortLabel(config.effort) : ''
  const modelLabel = `${providerName} · ${modelDisplay}${effortDisplay ? ` · ${effortDisplay}` : ''}`
  const folderName = getBaseName(config.cwd) || '未选择目录'
  const projectOptions = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const cwd of [config.cwd, ...projects]) {
      const value = (cwd ?? '').trim()
      if (!value || seen.has(value)) continue
      seen.add(value)
      result.push(value)
    }
    return result
  }, [config.cwd, projects])

  const inputDisabled = switching || submitting || stopping
  const slashQuery = value.startsWith('/')
    ? value.slice(1).split(/\s/)[0].toLowerCase()
    : ''
  const matchingSkills = value.startsWith('/') && !value.includes('\n')
    ? skills
        .filter(
          (skill) =>
            skill.enabled &&
            (!slashQuery || skill.name.toLowerCase().includes(slashQuery))
        )
        .slice(0, 8)
    : []
  const skillMenuOpen =
    value.startsWith('/') && !value.includes('\n') && matchingSkills.length > 0
  const mentionMatch = value.match(/@([^\s@]*)$/)
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : ''
  const mentionMenuOpen = Boolean(mentionMatch) && !value.includes('\n')
  const matchingMentions = mentionMenuOpen
    ? mentionFiles
        .filter(
          (entry) => !mentionQuery || entry.name.toLowerCase().includes(mentionQuery)
        )
        .slice(0, 8)
    : []
  const canSend =
    connected &&
    !inputDisabled &&
    (value.trim().length > 0 ||
      attachments.length > 0 ||
      selectedSkills.length > 0 ||
      selectedMentions.length > 0 ||
      textAttachments.length > 0)
  const placeholder = switching
    ? '正在载入会话…'
    : !connected
      ? 'ccli 尚未连接，可先输入内容…'
      : busy
        ? '继续补充要求，ccli 会在当前任务中处理…'
        : '随心输入'

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent.isComposing || composingRef.current || event.keyCode === 229) return
    event.preventDefault()
    if (mentionMenuOpen && matchingMentions.length > 0) {
      onAddMention(matchingMentions[0])
      onChange(value.replace(/@[^\s@]*$/, ''))
      return
    }
    if (skillMenuOpen) {
      const first = matchingSkills[0]
      onAddSkill({
        name: first.name,
        path: first.path,
        description: first.shortDescription || first.description || ''
      })
      onChange('')
      return
    }
    if (canSend) onSend()
  }

  const handleModelSelect = (nextValue: string): void => {
    const nextModel = resolveModel(models, nextValue || null)
    onConfigChange({
      model: nextValue || null,
      effort: normalizeEffortForModel(nextModel, config.effort)
    })
  }

  const addImageFiles = async (files: FileList | File[]): Promise<void> => {
    const items: Array<{ name: string; path: string }> = []
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) continue
      try {
        const dataUrl = await readAsDataURL(file)
        const saved = await window.ccli.saveImageData(dataUrl, file.name || 'image')
        items.push(saved)
      } catch {
        // Skip unreadable or oversized images.
      }
    }
    if (items.length > 0) onAddAttachments(items)
  }

  const pickImages = async (): Promise<void> => {
    const path = await window.ccli.chooseFile([
      { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }
    ])
    if (path) {
      onAddAttachments([{ name: path.split('/').pop() || 'image', path }])
    }
  }

  const pickTextFiles = async (): Promise<void> => {
    const path = await window.ccli.chooseFile([
      {
        name: '文档与代码',
        extensions: [
          'pdf', 'txt', 'md', 'doc', 'docx', 'rtf', 'html', 'htm',
          'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'java',
          'c', 'cpp', 'h', 'sh', 'yml', 'yaml', 'toml', 'xml', 'csv'
        ]
      }
    ])
    if (!path) return
    try {
      const extracted = await window.ccli.extractFileText(path)
      onAddTextAttachments([{ ...extracted, path }])
    } catch (error) {
      onError(error instanceof Error ? error.message : '文件读取失败')
    }
  }

  return (
    <div className="composer-wrap">
      {(config.sandbox === 'danger-full-access' || config.approval === 'never') ? (
        <div className="composer-warning" role="note">
          {config.sandbox === 'danger-full-access' && config.approval === 'never'
            ? '完全访问且自动批准：ccli 可在无确认的情况下运行命令并修改文件，请只在可信目录中使用。'
            : config.sandbox === 'danger-full-access'
              ? '完全访问：ccli 可读写工作目录之外的文件，请谨慎使用。'
              : '自动批准：敏感操作不会弹出确认。'}
        </div>
      ) : null}

      <div className="composer-context">
        <div className="composer-project-picker">
          <button
            type="button"
            className="project-picker-button"
            onClick={() => setProjectMenuOpen((open) => !open)}
            title={config.cwd || '选择项目'}
            aria-haspopup="menu"
            aria-expanded={projectMenuOpen}
          >
            <FolderOpen size={13} />
            <span>{folderName}</span>
            <ChevronDown size={12} />
          </button>
          {projectMenuOpen ? (
            <>
              <div className="project-picker-backdrop" onClick={() => setProjectMenuOpen(false)} />
              <div className="project-picker-menu" role="menu" aria-label="选择项目">
                <div className="project-picker-label">项目</div>
                {projectOptions.map((cwd) => (
                  <button
                    key={cwd}
                    type="button"
                    role="menuitem"
                    className={`project-picker-item ${cwd === config.cwd ? 'is-active' : ''}`}
                    onClick={() => {
                      onSelectProject(cwd)
                      setProjectMenuOpen(false)
                    }}
                  >
                    <Folder size={13} />
                    <span className="project-picker-name">{getBaseName(cwd) || cwd}</span>
                    <span className="project-picker-path" title={cwd}>{cwd}</span>
                  </button>
                ))}
                <button
                  type="button"
                  role="menuitem"
                  className="project-picker-item project-picker-new"
                  onClick={() => {
                    onChooseCwd()
                    setProjectMenuOpen(false)
                  }}
                >
                  <FolderPlus size={13} />
                  <span>新建项目…</span>
                </button>
              </div>
            </>
          ) : null}
        </div>
        <span className="context-chip" title={modelLabel}>
          <Cpu size={13} />
          <span>{modelLabel}</span>
        </span>
      </div>

      <div
        className={`composer-shell ${busy ? 'is-busy' : ''}`}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
          }
        }}
        onDrop={(event) => {
          if (event.dataTransfer.files.length === 0) return
          event.preventDefault()
          void addImageFiles(event.dataTransfer.files)
        }}
      >
        {skillMenuOpen ? (
          <div className="composer-skill-menu" role="listbox" aria-label="可用技能">
            {matchingSkills.map((skill) => (
              <button
                type="button"
                key={skill.path}
                className="composer-skill-option"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onAddSkill({
                    name: skill.name,
                    path: skill.path,
                    description: skill.shortDescription || skill.description || ''
                  })
                  onChange('')
                }}
              >
                <span className="composer-skill-name">{skill.name}</span>
                <span className="composer-skill-desc">
                  {skill.shortDescription || skill.description || skill.scope}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {mentionMenuOpen && matchingMentions.length > 0 ? (
          <div className="composer-skill-menu" role="listbox" aria-label="文件提及">
            {matchingMentions.map((entry) => (
              <button
                type="button"
                key={entry.path}
                className="composer-skill-option"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onAddMention(entry)
                  onChange(value.replace(/@[^\s@]*$/, ''))
                }}
              >
                <span className="composer-mention-name">
                  {entry.isDirectory ? <Folder size={12} /> : <File size={12} />}
                  <span className="composer-skill-name">{entry.name}</span>
                </span>
                <span className="composer-skill-desc">{entry.path}</span>
              </button>
            ))}
          </div>
        ) : null}

        {selectedSkills.length > 0 ? (
          <div className="composer-skills">
            {selectedSkills.map((skill) => (
              <span className="composer-skill-chip" key={skill.path} title={skill.description}>
                <Sparkles size={11} />
                <span>{skill.name}</span>
                <button
                  type="button"
                  className="composer-skill-remove"
                  onClick={() => onRemoveSkill(skill.path)}
                  aria-label={`移除技能 ${skill.name}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {selectedMentions.length > 0 ? (
          <div className="composer-skills">
            {selectedMentions.map((entry) => (
              <span
                className="composer-skill-chip composer-mention-chip"
                key={entry.path}
                title={entry.path}
              >
                {entry.isDirectory ? <Folder size={11} /> : <File size={11} />}
                <span>{entry.name}</span>
                <button
                  type="button"
                  className="composer-skill-remove"
                  onClick={() => onRemoveMention(entry.path)}
                  aria-label={`移除提及 ${entry.name}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {textAttachments.length > 0 ? (
          <div className="composer-skills">
            {textAttachments.map((file) => (
              <span
                className="composer-skill-chip composer-text-chip"
                key={file.id}
                title={file.path}
              >
                <FileText size={11} />
                <span>{file.name}</span>
                {file.truncated ? <span className="composer-text-truncated">已截断</span> : null}
                <button
                  type="button"
                  className="composer-skill-remove"
                  onClick={() => onRemoveTextAttachment(file.id)}
                  aria-label={`移除附件 ${file.name}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {attachments.length > 0 ? (
          <div className="composer-attachments">
            {attachments.map((attachment) => (
              <div className="composer-attachment" key={attachment.id} title={attachment.name}>
                <div className="composer-attachment-thumb">
                  <LocalImageThumb path={attachment.path} />
                </div>
                <span className="composer-attachment-name">{attachment.name}</span>
                <button
                  type="button"
                  className="composer-attachment-remove"
                  onClick={() => onRemoveAttachment(attachment.id)}
                  aria-label={`移除 ${attachment.name}`}
                  title="移除"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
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
          onPaste={(event) => {
            const files = event.clipboardData?.files
            if (files && files.length > 0) {
              event.preventDefault()
              void addImageFiles(files)
            }
          }}
        />

        <div className="composer-bottom">
          <div className="composer-tools">
            <label className="composer-field">
              <span className="composer-field-label">审批</span>
              <select
                aria-label="审批策略"
                value={config.approval}
                disabled={inputDisabled}
                onChange={(event) => {
                  const next = event.target.value as SessionConfig['approval']
                  onConfigChange({ approval: next })
                }}
              >
                {APPROVAL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>

            <label className="composer-field">
              <span className="composer-field-label">沙箱</span>
              <select
                aria-label="沙箱模式"
                value={config.sandbox}
                disabled={inputDisabled}
                onChange={(event) => {
                  const next = event.target.value as SessionConfig['sandbox']
                  onConfigChange({ sandbox: next })
                }}
              >
                {SANDBOX_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="composer-actions">
            <button
              type="button"
              className="composer-attach-button"
              onClick={() => void pickImages()}
              disabled={inputDisabled}
              aria-label="添加图片"
              title="添加图片（也可直接粘贴或拖拽图片）"
            >
              <Paperclip size={15} />
            </button>
            <button
              type="button"
              className="composer-attach-button"
              onClick={() => void pickTextFiles()}
              disabled={inputDisabled}
              aria-label="附加文档或代码文件"
              title="附加文档或代码文件（PDF、Word、文本、代码）"
            >
              <FilePlus size={15} />
            </button>

            {busy ? (
              <button
                type="button"
                className="composer-stop-button"
                onClick={onStop}
                disabled={!connected || stopping || submitting || switching}
                aria-label={stopping ? '正在停止任务' : '停止任务'}
                title={stopping ? '正在停止任务…' : '停止当前任务'}
              >
                {stopping ? <Loader2 size={15} className="spin" /> : <Square size={13} fill="currentColor" />}
              </button>
            ) : null}

            <div className="composer-model-group">
            <label className="composer-field composer-provider">
              <span className="composer-field-label">供应商</span>
              <select
                aria-label="模型供应商"
                value={providerId}
                disabled={inputDisabled || providers.length === 0}
                onChange={(event) => onProviderChange(event.target.value)}
              >
                {providers.length === 0 ? <option value="openai">OpenAI</option> : null}
                {providers.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </select>
            </label>
            <span className="composer-field-sep" aria-hidden="true" />

            <label className="composer-field composer-model">
              <span className="composer-field-label">模型</span>
              <select
                aria-label="模型"
                value={config.model ?? ''}
                disabled={inputDisabled || modelOptions.length === 0}
                onChange={(event) => handleModelSelect(event.target.value)}
              >
                {modelOptions.length === 0 ? <option value="">未配置模型</option> : null}
                {modelOptions.map((model) => (
                  <option key={model.id || model.model} value={model.model}>
                    {model.displayName || model.model}
                  </option>
                ))}
              </select>
            </label>
            <span className="composer-field-sep" aria-hidden="true" />

            <label className="composer-field composer-effort">
              <span className="composer-field-label">思考强度</span>
              <select
                aria-label="思考强度"
                value={config.effort}
                disabled={inputDisabled || effortOptions.length === 0}
                onChange={(event) => onConfigChange({ effort: event.target.value })}
              >
                {effortOptions.length === 0 ? (
                  <option value={config.effort}>{config.effort || '默认'}</option>
                ) : (
                  effortOptions.map((option) => (
                    <option key={option.value} value={option.value} title={'description' in option && typeof option.description === 'string' ? option.description : undefined}>
                      {option.label}
                    </option>
                  ))
                )}
              </select>
            </label>
            </div>

            <button
              type="button"
              className="composer-send-button"
              onClick={onSend}
              disabled={!canSend}
              aria-label={busy ? '发送补充指令' : '发送消息'}
              title={!connected ? 'ccli 尚未连接' : busy ? '追加到当前任务 (Enter)' : '发送 (Enter)'}
            >
              {submitting ? <Loader2 size={16} className="spin" /> : <ArrowUp size={17} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
