import type { JSX } from 'react'
import {
  AlertCircle,
  Cpu,
  FileCode2,
  FolderOpen,
  ListTodo,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Wrench
} from 'lucide-react'
import type { CodexStatus } from '@shared/protocol'

interface EmptyStateProps {
  cwd: string
  modelLabel: string
  status: CodexStatus
  busy: boolean
  reconnecting: boolean
  onPrompt: (text: string) => void
  onReconnect: () => void
  onOpenSettings: () => void
}

const STARTERS = [
  {
    icon: Search,
    title: '了解这个项目',
    description: '梳理项目结构、入口和关键脚本',
    prompt: '请先了解当前工作目录的项目结构、技术栈、入口文件和关键脚本，并给我一个简明概览。'
  },
  {
    icon: Wrench,
    title: '查找并修复问题',
    description: '定位可疑代码并给出最小修复',
    prompt: '请检查当前项目中最值得优先处理的问题，定位根因并直接完成修复。'
  },
  {
    icon: FileCode2,
    title: '补充自动化测试',
    description: '为核心逻辑增加有价值的测试',
    prompt: '请查看当前项目的核心逻辑，补充针对关键路径和边界条件的自动化测试。'
  },
  {
    icon: ListTodo,
    title: '拆解一个开发任务',
    description: '先形成计划，再逐步落地',
    prompt: '我想在当前项目中实现一个新功能。请先阅读相关代码，列出实现计划，然后逐步完成。'
  }
] as const

function statusCopy(status: CodexStatus): { label: string; detail: string } {
  switch (status.state) {
    case 'connected':
      return {
        label: '已连接本地 Codex CLI',
        detail: status.version ? `${status.version} · 可随时开始新任务` : '可随时开始新任务'
      }
    case 'starting':
      return { label: '正在启动 Codex CLI', detail: '正在初始化本地 app-server 连接…' }
    case 'disconnected':
      return { label: '尚未连接 Codex CLI', detail: status.error || '请检查可执行文件路径并重新连接。' }
    case 'error':
    default:
      return { label: 'Codex 连接异常', detail: status.error || '无法连接到本地 Codex CLI。' }
  }
}

export function EmptyState({
  cwd,
  modelLabel,
  status,
  busy,
  reconnecting,
  onPrompt,
  onReconnect,
  onOpenSettings
}: EmptyStateProps): JSX.Element {
  const connected = status.state === 'connected'
  const copy = statusCopy(status)
  const promptsDisabled = !connected || busy

  return (
    <div className="empty-state">
      <div className="hero-card">
        <div className="hero-logo-wrap">
          <img src="./icon.png" alt="ccli-dsh" className="hero-logo" />
          <span className="hero-spark" aria-hidden="true">
            <Sparkles size={16} />
          </span>
        </div>
        <h1 className="hero-title">今天想让 Codex 做什么？</h1>
        <p className="hero-subtitle">
          直接描述你的目标。Codex 会在本地工作目录中阅读代码、运行命令并完成修改。
        </p>

        <div className="hero-context">
          <div className="context-chip context-chip-wide" title={cwd}>
            <FolderOpen size={14} />
            <span>{cwd || '未选择工作目录'}</span>
          </div>
          <div className="context-chip" title={modelLabel}>
            <Cpu size={14} />
            <span>{modelLabel}</span>
          </div>
        </div>

        {connected ? (
          <div className="hero-connection is-connected">
            <span className="connection-dot" aria-hidden="true" />
            <div>
              <strong>{copy.label}</strong>
              <span>{copy.detail}</span>
            </div>
          </div>
        ) : (
          <div className={`hero-connection ${status.state === 'starting' ? 'is-starting' : 'is-error'}`} role="status">
            {status.state === 'starting' ? <Loader2 size={17} className="spin" /> : <AlertCircle size={17} />}
            <div className="hero-connection-copy">
              <strong>{copy.label}</strong>
              <span>{copy.detail}</span>
            </div>
            {status.state !== 'starting' ? (
              <div className="hero-connection-actions">
                <button type="button" className="button primary small" onClick={onReconnect} disabled={reconnecting}>
                  {reconnecting ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                  重新连接
                </button>
                <button type="button" className="button subtle small" onClick={onOpenSettings}>
                  <Settings size={14} />
                  打开设置
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <div className="starter-section">
        <div className="starter-heading">
          <span>快速开始</span>
          <span className="starter-hint">点击即可发送</span>
        </div>
        <div className="starter-grid">
          {STARTERS.map((starter) => {
            const Icon = starter.icon
            return (
              <button
                key={starter.title}
                type="button"
                className="starter-card"
                onClick={() => onPrompt(starter.prompt)}
                disabled={promptsDisabled}
              >
                <span className="starter-icon">
                  <Icon size={18} />
                </span>
                <span className="starter-copy">
                  <strong>{starter.title}</strong>
                  <span>{starter.description}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
