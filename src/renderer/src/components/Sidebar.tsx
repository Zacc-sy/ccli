import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  FolderGit2,
  FolderOpen,
  Loader2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  X
} from 'lucide-react'
import type { CodexStatus, ThreadSummary } from '@shared/protocol'
import {
  formatRelativeTime,
  getBaseName,
  isThreadBusy,
  truncateMiddle
} from '../lib/format'
import { getThreadTitle } from '../lib/thread-state'

interface SidebarProps {
  collapsed: boolean
  threads: ThreadSummary[]
  currentThreadId: string | null
  currentCwd: string
  status: CodexStatus
  loadingThreadId: string | null
  navigationDisabled: boolean
  onToggleCollapsed: () => void
  onNewThread: () => void
  onSelectThread: (threadId: string) => void
  onChooseCwd: () => void
  onOpenSettings: () => void
}

function statusLabel(status: CodexStatus): string {
  switch (status.state) {
    case 'connected':
      return 'Codex 已连接'
    case 'starting':
      return '正在连接…'
    case 'disconnected':
      return '尚未连接'
    case 'error':
    default:
      return '连接异常'
  }
}

function statusTone(status: CodexStatus): string {
  if (status.state === 'connected') return 'success'
  if (status.state === 'starting') return 'starting'
  return 'error'
}

export function Sidebar({
  collapsed,
  threads,
  currentThreadId,
  currentCwd,
  status,
  loadingThreadId,
  navigationDisabled,
  onToggleCollapsed,
  onNewThread,
  onSelectThread,
  onChooseCwd,
  onOpenSettings
}: SidebarProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const uniqueThreads = useMemo(() => {
    const seen = new Set<string>()
    const result: ThreadSummary[] = []
    for (const thread of threads) {
      if (seen.has(thread.id)) continue
      seen.add(thread.id)
      result.push(thread)
    }
    return result
  }, [threads])

  const filteredThreads = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return uniqueThreads
    return uniqueThreads.filter((thread) => {
      const title = getThreadTitle(thread).toLowerCase()
      const preview = (thread.preview ?? '').toLowerCase()
      const cwd = (thread.cwd ?? '').toLowerCase()
      return title.includes(needle) || preview.includes(needle) || cwd.includes(needle)
    })
  }, [query, uniqueThreads])

  const currentFolder = getBaseName(currentCwd) || '未选择目录'
  const connected = status.state === 'connected'

  if (collapsed) {
    return (
      <aside className="sidebar is-collapsed" aria-label="侧栏">
        <div className="sidebar-rail">
          <div className="sidebar-brand-rail" title="ccli-dsh">
            <img src="./icon.png" alt="ccli-dsh" />
          </div>
          <button
            type="button"
            className="rail-button primary"
            onClick={onNewThread}
            disabled={navigationDisabled}
            title="新会话"
            aria-label="新会话"
          >
            <Plus size={19} />
          </button>
          <button
            type="button"
            className="rail-button"
            onClick={onChooseCwd}
            disabled={navigationDisabled}
            title={`工作目录：${currentCwd || '未选择'}\n点击切换并开始新会话`}
            aria-label="选择工作目录"
          >
            <FolderOpen size={18} />
          </button>
          <div className="rail-spacer" />
          <button
            type="button"
            className="rail-button"
            onClick={onOpenSettings}
            title="设置"
            aria-label="打开设置"
          >
            <Settings size={18} />
          </button>
          <div className={`rail-status status-${statusTone(status)}`} title={status.error || statusLabel(status)}>
            <span className="connection-dot" aria-hidden="true" />
          </div>
          <button
            type="button"
            className="rail-button"
            onClick={onToggleCollapsed}
            title="展开侧栏"
            aria-label="展开侧栏"
          >
            <PanelLeftOpen size={18} />
          </button>
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar" aria-label="侧栏">
      <div className="sidebar-inner">
        <div className="sidebar-brand-row">
          <div className="sidebar-brand">
            <img src="./icon.png" alt="" className="brand-icon" />
            <div>
              <div className="brand-name">ccli-dsh</div>
              <div className="brand-subtitle">Codex CLI 桌面工作台</div>
            </div>
          </div>
          <button
            type="button"
            className="icon-button sidebar-collapse-button"
            onClick={onToggleCollapsed}
            title="收起侧栏"
            aria-label="收起侧栏"
          >
            <PanelLeftClose size={17} />
          </button>
        </div>

        <button
          type="button"
          className="new-thread-button"
          onClick={onNewThread}
          disabled={navigationDisabled}
        >
          {navigationDisabled ? <Loader2 size={17} className="spin" /> : <Plus size={17} />}
          <span>新会话</span>
          <span className="new-thread-shortcut" aria-hidden="true">⌘ N</span>
        </button>

        <div className="sidebar-section">
          <div className="sidebar-section-label">工作目录</div>
          <button
            type="button"
            className="cwd-card"
            onClick={onChooseCwd}
            disabled={navigationDisabled}
            title={`${currentCwd || '未选择工作目录'}\n点击切换目录并开始新会话`}
          >
            <span className="cwd-icon">
              <FolderGit2 size={17} />
            </span>
            <span className="cwd-copy">
              <strong>{currentFolder}</strong>
              <span>{truncateMiddle(currentCwd || '未选择工作目录', 34)}</span>
            </span>
            <span className="cwd-change">更换</span>
          </button>
        </div>

        <div className="sidebar-search">
          <Search size={15} className="search-icon" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索会话、内容或目录"
            aria-label="搜索会话"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>

        <div className="thread-list-heading">
          <span>最近会话</span>
          <span className="thread-count">{query ? `${filteredThreads.length}/${threads.length}` : threads.length}</span>
        </div>

        <div className="thread-list" role="list">
          {filteredThreads.length === 0 ? (
            <div className="thread-list-empty">
              <MessageSquare size={22} />
              <span>{query ? '没有匹配的会话' : '还没有会话，开始第一段对话吧'}</span>
            </div>
          ) : (
            filteredThreads.map((thread) => {
              const active = currentThreadId === thread.id
              const loading = loadingThreadId === thread.id
              const running = isThreadBusy(thread.status)
              const title = getThreadTitle(thread)
              return (
                <button
                  key={thread.id}
                  type="button"
                  role="listitem"
                  className={`thread-item ${active ? 'is-active' : ''}`}
                  onClick={() => onSelectThread(thread.id)}
                  disabled={navigationDisabled}
                  aria-current={active ? 'page' : undefined}
                  title={`${title}\n${thread.cwd || ''}`}
                >
                  <span className="thread-item-top">
                    <span className="thread-item-title">{title}</span>
                    <span className="thread-item-time">{loading ? '载入中' : formatRelativeTime(thread.updatedAt, now)}</span>
                  </span>
                  {thread.preview && thread.preview !== title ? (
                    <span className="thread-item-preview">{thread.preview}</span>
                  ) : null}
                  <span className="thread-item-bottom">
                    <span className={`thread-status-dot ${running ? 'is-running' : ''}`} aria-label={running ? '运行中' : '空闲'} />
                    <span className="thread-item-cwd">{truncateMiddle(thread.cwd || '无目录', 30)}</span>
                    {loading ? <Loader2 size={12} className="spin thread-loading-spinner" /> : null}
                  </span>
                </button>
              )
            })
          )}
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className={`connection-card status-${statusTone(status)}`}
            onClick={onOpenSettings}
            title={status.error || statusLabel(status)}
          >
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-copy">
              <strong>{statusLabel(status)}</strong>
              <span>
                {connected
                  ? status.version || '本地 app-server'
                  : status.error || (status.state === 'starting' ? '正在初始化…' : '点击打开连接设置')}
              </span>
            </span>
            <Settings size={15} className="connection-settings-icon" />
          </button>
        </div>
      </div>
    </aside>
  )
}
