import { useEffect, useMemo, useState } from 'react'
import {
  ArchiveRestore,
  Blocks,
  ChevronRight,
  Folder,
  Layers,
  Loader2,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SquarePen,
  X
} from 'lucide-react'
import type { JSX } from 'react'
import type {
  CodexStatus,
  ThreadListResponse,
  ThreadSectionInfo,
  ThreadSummary
} from '@shared/protocol'
import { formatRelativeTime, getBaseName, isThreadBusy } from '../lib/format'
import { getThreadTitle } from '../lib/thread-state'
import { OverlayScroll } from './OverlayScroll'

const PINNED_KEY = 'ccli-dsh.pinnedThreads'

interface SidebarProps {
  collapsed: boolean
  threads: ThreadSummary[]
  sections: ThreadSectionInfo[]
  archivedThreads: ThreadSummary[]
  archivedOpen: boolean
  onToggleArchived: () => void
  onUnarchiveThread: (threadId: string) => void
  currentThreadId: string | null
  currentCwd: string
  status: CodexStatus
  loadingThreadId: string | null
  navigationDisabled: boolean
  searchOpen: boolean
  onToggleSearch: () => void
  onNewThread: () => void
  onOpenPlugins: () => void
  onSelectThread: (threadId: string) => void
  onChooseCwd: () => void
  onNewThreadInCwd: (cwd: string) => void
  onArchiveThread: (threadId: string) => void
  onDeleteThread: (threadId: string) => void
  onRenameThread: (threadId: string, name: string) => void
  onCreateSection: (name: string) => void
  onRenameSection: (sectionId: string, name: string) => void
  onDeleteSection: (sectionId: string) => void
  onMoveThreadToSection: (threadId: string, sectionId: string | null) => void
  onCompactThread: (threadId: string) => void
  onForkThread: (threadId: string) => void
  onReviewThread: (threadId: string) => void
  projects: string[]
  onArchiveProject: (cwd: string) => void
  onDeleteProject: (cwd: string) => void
  onOpenSettings: () => void
}

interface ProjectGroup {
  cwd: string
  threads: ThreadSummary[]
  latest: number
}

function statusLabel(status: CodexStatus): string {
  switch (status.state) {
    case 'connected':
      return 'ccli 已连接'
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

function normalizeCwd(value: string | null | undefined): string {
  return (value ?? '').replace(/[\\/]+$/, '')
}

function readPinnedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(PINNED_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === 'string') : []
  } catch {
    return []
  }
}

export function Sidebar({
  collapsed,
  threads,
  sections,
  archivedThreads,
  archivedOpen,
  onToggleArchived,
  onUnarchiveThread,
  currentThreadId,
  currentCwd,
  status,
  loadingThreadId,
  navigationDisabled,
  searchOpen,
  onToggleSearch,
  onNewThread,
  onOpenPlugins,
  onSelectThread,
  onChooseCwd,
  onNewThreadInCwd,
  onArchiveThread,
  onDeleteThread,
  onRenameThread,
  onCreateSection,
  onRenameSection,
  onDeleteSection,
  onMoveThreadToSection,
  onCompactThread,
  onForkThread,
  onReviewThread,
  projects,
  onArchiveProject,
  onDeleteProject,
  onOpenSettings
}: SidebarProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [serverResults, setServerResults] = useState<ThreadSummary[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [pinnedIds, setPinnedIds] = useState<string[]>(readPinnedIds)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [openProjectMenu, setOpenProjectMenu] = useState<string | null>(null)
  const [openSectionMenu, setOpenSectionMenu] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const currentDir = normalizeCwd(currentCwd)
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(
    () => new Set(currentDir ? [currentDir] : [])
  )
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setExpandedProjects((previous) => {
      if (!currentDir || previous.has(currentDir)) return previous
      const next = new Set(previous)
      next.add(currentDir)
      return next
    })
  }, [currentDir])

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

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds])

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setServerResults(null)
      setSearching(false)
      return
    }
    let disposed = false
    const timer = window.setTimeout(() => {
      setSearching(true)
      void window.ccli
        .rpc<ThreadListResponse>('thread/list', {
          searchTerm: term,
          limit: 50,
          modelProviders: []
        })
        .then((response) => {
          if (disposed) return
          const data = Array.isArray(response?.data) ? response.data : []
          const seen = new Set<string>()
          const unique: ThreadSummary[] = []
          for (const thread of data) {
            if (!thread?.id || seen.has(thread.id)) continue
            seen.add(thread.id)
            unique.push(thread)
          }
          setServerResults(unique)
        })
        .catch(() => {
          if (!disposed) setServerResults(null)
        })
        .finally(() => {
          if (!disposed) setSearching(false)
        })
    }, 250)
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [query])

  const filteredThreads = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return uniqueThreads
    if (serverResults) return serverResults
    return uniqueThreads.filter((thread) => {
      const title = getThreadTitle(thread).toLowerCase()
      const preview = (thread.preview ?? '').toLowerCase()
      const cwd = (thread.cwd ?? '').toLowerCase()
      return title.includes(needle) || preview.includes(needle) || cwd.includes(needle)
    })
  }, [query, serverResults, uniqueThreads])

  const connected = status.state === 'connected'

  const pinnedThreads = uniqueThreads.filter(
    (thread) => pinnedSet.has(thread.id) || thread.section?.name === 'Pinned'
  )
  const visibleSections = sections.filter((section) => section.name !== 'Pinned')

  const projectGroups = useMemo<ProjectGroup[]>(() => {
    const map = new Map<string, ProjectGroup>()
    for (const project of projects) {
      const cwd = normalizeCwd(project)
      if (cwd && !map.has(cwd)) {
        map.set(cwd, { cwd, threads: [], latest: 0 })
      }
    }
    for (const thread of uniqueThreads) {
      if (pinnedSet.has(thread.id)) continue
      if (thread.section?.id) continue
      const cwd = normalizeCwd(thread.cwd)
      if (!cwd) continue
      let group = map.get(cwd)
      if (!group) {
        group = { cwd, threads: [], latest: 0 }
        map.set(cwd, group)
      }
      group.threads.push(thread)
      group.latest = Math.max(group.latest, thread.updatedAt ?? 0)
    }
    if (currentDir && !map.has(currentDir)) {
      map.set(currentDir, { cwd: currentDir, threads: [], latest: 0 })
    }
    return [...map.values()].sort((a, b) => b.latest - a.latest)
  }, [uniqueThreads, pinnedSet, currentDir, projects])

  const ungroupedThreads = uniqueThreads.filter(
    (thread) =>
      !pinnedSet.has(thread.id) && !thread.section?.id && !normalizeCwd(thread.cwd)
  )

  const togglePin = (threadId: string): void => {
    setPinnedIds((previous) => {
      const next = previous.includes(threadId)
        ? previous.filter((entry) => entry !== threadId)
        : [threadId, ...previous]
      try {
        window.localStorage.setItem(PINNED_KEY, JSON.stringify(next))
      } catch {
        // Persistence is best-effort.
      }
      return next
    })
  }

  const toggleProject = (cwd: string): void => {
    setExpandedProjects((previous) => {
      const next = new Set(previous)
      if (next.has(cwd)) {
        next.delete(cwd)
      } else {
        next.add(cwd)
      }
      return next
    })
  }

  const toggleSection = (sectionId: string): void => {
    setExpandedSections((previous) => {
      const next = new Set(previous)
      if (next.has(sectionId)) {
        next.delete(sectionId)
      } else {
        next.add(sectionId)
      }
      return next
    })
  }

  const renderThread = (thread: ThreadSummary): JSX.Element => {
    const active = currentThreadId === thread.id
    const loading = loadingThreadId === thread.id
    const running = isThreadBusy(thread.status)
    const pinned = pinnedSet.has(thread.id)
    const menuOpen = openMenuId === thread.id
    const title = getThreadTitle(thread)
    const renaming = renamingId === thread.id
    return (
      <div
        key={thread.id}
        className={`thread-item ${active ? 'is-active' : ''} ${menuOpen ? 'is-menu-open' : ''}`}
        role="listitem"
      >
        {renaming ? (
          <input
            className="thread-rename-input"
            value={renameValue}
            autoFocus
            aria-label="会话标题"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setRenameValue(event.target.value)}
            onBlur={() => setRenamingId(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                const next = renameValue.trim()
                if (next) onRenameThread(thread.id, next)
                setRenamingId(null)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                setRenamingId(null)
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="thread-item-main"
            onClick={() => onSelectThread(thread.id)}
            disabled={navigationDisabled}
            aria-current={active ? 'page' : undefined}
            title={`${title}\n${thread.cwd || ''}`}
          >
            <span className="thread-item-title">{title}</span>
            {loading ? (
              <Loader2 size={12} className="spin thread-loading-spinner" />
            ) : (
              <span className="thread-item-time">{formatRelativeTime(thread.updatedAt, now)}</span>
            )}
            <span className={`thread-status-dot ${running ? 'is-running' : ''}`} aria-label={running ? '运行中' : '空闲'} />
          </button>
        )}
        <span
          role="button"
          tabIndex={0}
          className="thread-pin-button"
          aria-label={pinned ? '取消置顶' : '置顶会话'}
          title={pinned ? '取消置顶' : '置顶会话'}
          onClick={(event) => {
            event.stopPropagation()
            togglePin(thread.id)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              event.stopPropagation()
              togglePin(thread.id)
            }
          }}
        >
          {pinned ? <PinOff size={12} /> : <Pin size={12} />}
        </span>
        <button
          type="button"
          className="thread-menu-button"
          aria-label="会话菜单"
          title="会话菜单"
          aria-expanded={menuOpen}
          onClick={(event) => {
            event.stopPropagation()
            setOpenMenuId(menuOpen ? null : thread.id)
          }}
        >
          <MoreHorizontal size={13} />
        </button>
        {menuOpen ? (
          <>
            <div className="thread-menu-backdrop" onClick={() => setOpenMenuId(null)} />
            <div className="thread-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  onNewThreadInCwd(thread.cwd || '')
                  setOpenMenuId(null)
                }}
              >
                在该项目中新建会话
              </button>
              {visibleSections.length > 0 ? (
                <>
                  <div className="thread-menu-label">移动到分区</div>
                  {visibleSections.map((section) => (
                    <button
                      type="button"
                      role="menuitem"
                      className="thread-menu-item"
                      key={section.id}
                      onClick={() => {
                        onMoveThreadToSection(thread.id, section.id)
                        setOpenMenuId(null)
                      }}
                    >
                      {section.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    className="thread-menu-item"
                    onClick={() => {
                      onMoveThreadToSection(thread.id, null)
                      setOpenMenuId(null)
                    }}
                  >
                    移出分区
                  </button>
                </>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  setRenamingId(thread.id)
                  setRenameValue(title)
                  setOpenMenuId(null)
                }}
              >
                重命名会话
              </button>
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  togglePin(thread.id)
                  setOpenMenuId(null)
                }}
              >
                {pinned ? '取消置顶' : '置顶会话'}
              </button>
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  onCompactThread(thread.id)
                  setOpenMenuId(null)
                }}
              >
                压缩上下文
              </button>
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  onForkThread(thread.id)
                  setOpenMenuId(null)
                }}
              >
                从此处分支
              </button>
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  onReviewThread(thread.id)
                  setOpenMenuId(null)
                }}
              >
                审查未提交改动
              </button>
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item"
                onClick={() => {
                  onArchiveThread(thread.id)
                  setOpenMenuId(null)
                }}
              >
                归档会话
              </button>
              <button
                type="button"
                role="menuitem"
                className="thread-menu-item is-danger"
                onClick={() => {
                  onDeleteThread(thread.id)
                  setOpenMenuId(null)
                }}
              >
                删除会话
              </button>
            </div>
          </>
        ) : null}
      </div>
    )
  }

  const renderArchivedThread = (thread: ThreadSummary): JSX.Element => {
    const title = getThreadTitle(thread)
    return (
      <div className="thread-item is-archived" role="listitem">
        <button
          type="button"
          className="thread-item-main"
          onClick={() => onSelectThread(thread.id)}
          disabled={navigationDisabled}
          title={`${title}\n${thread.cwd || ''}`}
        >
          <span className="thread-item-title">{title}</span>
          <span className="thread-item-time">{formatRelativeTime(thread.updatedAt, now)}</span>
        </button>
        <button
          type="button"
          className="thread-pin-button"
          title="取消归档"
          aria-label="取消归档"
          onClick={(event) => {
            event.stopPropagation()
            onUnarchiveThread(thread.id)
          }}
        >
          <ArchiveRestore size={12} />
        </button>
      </div>
    )
  }

  if (collapsed) {
    return (
      <aside className="sidebar is-collapsed" aria-label="侧栏">
        <div className="sidebar-rail">
          <div className="sidebar-brand-rail" title="ccli">
            <img src="./icon.png" alt="ccli" />
          </div>
          <button
            type="button"
            className="rail-button primary"
            onClick={onNewThread}
            disabled={navigationDisabled}
            title="新聊天"
            aria-label="新聊天"
          >
            <SquarePen size={18} />
          </button>
          <button
            type="button"
            className="rail-button"
            onClick={onOpenPlugins}
            title="插件"
            aria-label="插件"
          >
            <Blocks size={18} />
          </button>
          <button
            type="button"
            className="rail-button"
            onClick={onChooseCwd}
            disabled={navigationDisabled}
            title={`工作目录：${currentCwd || '未选择'}`}
            aria-label="选择工作目录"
          >
            <Folder size={18} />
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
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar" aria-label="侧栏">
      <OverlayScroll className="sidebar-scroll" contentClassName="sidebar-scroll-content">
        {searchOpen ? (
          <div className="sidebar-search">
            {searching ? (
              <Loader2 size={14} className="search-icon spin" aria-hidden="true" />
            ) : (
              <Search size={15} className="search-icon" aria-hidden="true" />
            )}
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索会话或目录"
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
        ) : null}

        <button
          type="button"
          className="nav-item nav-item-primary"
          onClick={onNewThread}
          disabled={navigationDisabled}
        >
          {navigationDisabled ? <Loader2 size={16} className="spin" /> : <SquarePen size={16} />}
          <span>新聊天</span>
        </button>

        <button type="button" className="nav-item" onClick={onOpenPlugins}>
          <Blocks size={16} />
          <span>插件</span>
        </button>

        {query ? (
          <div className="sidebar-section">
            <div className="sidebar-section-label">
              <span>搜索结果</span>
              <span className="thread-count">{filteredThreads.length}</span>
            </div>
            <div className="thread-list" role="list">
              {filteredThreads.length === 0 ? (
                <div className="thread-list-empty">没有匹配的会话</div>
              ) : (
                filteredThreads.map(renderThread)
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="sidebar-section">
              <div className="sidebar-section-label">
                <span>置顶</span>
                <span className="thread-count">{pinnedThreads.length}</span>
              </div>
              <div className="thread-list" role="list">
                {pinnedThreads.length === 0 ? (
                  <div className="thread-list-empty">点击会话右侧的图钉即可置顶</div>
                ) : (
                  pinnedThreads.map(renderThread)
                )}
              </div>
            </div>

            <div className="sidebar-section">
              <div className="sidebar-section-label">
                <span>分区</span>
                <button
                  type="button"
                  className="sidebar-inline-add"
                  title="新建分区"
                  aria-label="新建分区"
                  onClick={() => {
                    const name = window.prompt('分区名称')
                    if (name) onCreateSection(name)
                  }}
                >
                  <Plus size={12} />
                </button>
              </div>
              {visibleSections.length === 0 ? (
                <div className="thread-list-empty">还没有分区</div>
              ) : (
                <div className="project-list">
                  {visibleSections.map((section) => {
                    const sectionThreads = uniqueThreads.filter(
                      (thread) => thread.section?.id === section.id
                    )
                    const expanded = expandedSections.has(section.id)
                    return (
                      <div className="project-group" key={section.id}>
                        <div className="project-row-wrap">
                          <button
                            type="button"
                            className={`project-row ${expanded ? 'is-open' : ''}`}
                            onClick={() => toggleSection(section.id)}
                            title={section.name}
                          >
                            <Layers size={16} />
                            <span className="project-name">{section.name}</span>
                            <span className="project-count">{sectionThreads.length}</span>
                            <ChevronRight size={14} className="project-chevron" />
                          </button>
                          <button
                            type="button"
                            className="project-menu-button"
                            aria-label="分区菜单"
                            title="分区菜单"
                            aria-expanded={openSectionMenu === section.id}
                            onClick={(event) => {
                              event.stopPropagation()
                              setOpenSectionMenu(openSectionMenu === section.id ? null : section.id)
                            }}
                          >
                            <MoreHorizontal size={13} />
                          </button>
                          {openSectionMenu === section.id ? (
                            <>
                              <div
                                className="thread-menu-backdrop"
                                onClick={() => setOpenSectionMenu(null)}
                              />
                              <div className="thread-menu project-menu" role="menu">
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="thread-menu-item"
                                  onClick={() => {
                                    const next = window.prompt('分区名称', section.name)
                                    if (next) onRenameSection(section.id, next)
                                    setOpenSectionMenu(null)
                                  }}
                                >
                                  重命名分区
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="thread-menu-item is-danger"
                                  onClick={() => {
                                    onDeleteSection(section.id)
                                    setOpenSectionMenu(null)
                                  }}
                                >
                                  删除分区
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>
                        {expanded ? (
                          <div className="thread-list project-thread-list" role="list">
                            {sectionThreads.length === 0 ? (
                              <div className="thread-list-empty">该分区还没有会话</div>
                            ) : (
                              sectionThreads.map(renderThread)
                            )}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="sidebar-section">
              <div className="sidebar-section-label">
                <span>项目</span>
                <span className="thread-count">{projectGroups.length}</span>
              </div>
              <div className="project-list">
                {projectGroups.map((group) => {
                  const expanded = expandedProjects.has(group.cwd)
                  return (
                    <div className="project-group" key={group.cwd}>
                      <div className="project-row-wrap">
                        <button
                          type="button"
                          className={`project-row ${expanded ? 'is-open' : ''}`}
                          onClick={() => toggleProject(group.cwd)}
                          onContextMenu={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            setOpenProjectMenu(openProjectMenu === group.cwd ? null : group.cwd)
                          }}
                          title={group.cwd}
                        >
                          <Folder size={16} />
                          <span className="project-name">{getBaseName(group.cwd) || group.cwd}</span>
                          <span className="project-count">{group.threads.length}</span>
                          <ChevronRight size={14} className="project-chevron" />
                        </button>
                        <button
                          type="button"
                          className="project-new-button"
                          onClick={() => onNewThreadInCwd(group.cwd)}
                          disabled={navigationDisabled}
                          title="在该项目中新建会话"
                          aria-label={`在 ${getBaseName(group.cwd) || group.cwd} 中新建会话`}
                        >
                          <Plus size={13} />
                        </button>
                        <button
                          type="button"
                          className="project-menu-button"
                          aria-label="项目菜单"
                          title="项目菜单"
                          aria-expanded={openProjectMenu === group.cwd}
                          onClick={(event) => {
                            event.stopPropagation()
                            setOpenProjectMenu(openProjectMenu === group.cwd ? null : group.cwd)
                          }}
                        >
                          <MoreHorizontal size={13} />
                        </button>
                        {openProjectMenu === group.cwd ? (
                          <>
                            <div className="thread-menu-backdrop" onClick={() => setOpenProjectMenu(null)} />
                            <div className="thread-menu project-menu" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="thread-menu-item"
                                onClick={() => {
                                  onNewThreadInCwd(group.cwd)
                                  setOpenProjectMenu(null)
                                }}
                              >
                                新建会话
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="thread-menu-item"
                                onClick={() => {
                                  onArchiveProject(group.cwd)
                                  setOpenProjectMenu(null)
                                }}
                              >
                                归档项目会话
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="thread-menu-item is-danger"
                                onClick={() => {
                                  onDeleteProject(group.cwd)
                                  setOpenProjectMenu(null)
                                }}
                              >
                                删除项目
                              </button>
                            </div>
                          </>
                        ) : null}
                      </div>
                      {expanded ? (
                        <div className="thread-list project-thread-list" role="list">
                          {group.threads.length === 0 ? (
                            <div className="thread-list-empty">该项目还没有会话</div>
                          ) : (
                            group.threads.map(renderThread)
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
                {projectGroups.length === 0 ? (
                  <div className="thread-list-empty">还没有项目会话</div>
                ) : null}
              </div>
            </div>

            <div className="sidebar-section">
              <button
                type="button"
                className="sidebar-section-label sidebar-section-toggle"
                onClick={onToggleArchived}
                aria-expanded={archivedOpen}
              >
                <span>已归档</span>
                <span className="thread-count">{archivedThreads.length}</span>
                <ChevronRight size={13} className={`project-chevron ${archivedOpen ? 'is-open' : ''}`} />
              </button>
              {archivedOpen ? (
                <div className="thread-list" role="list">
                  {archivedThreads.length === 0 ? (
                    <div className="thread-list-empty">没有已归档的会话</div>
                  ) : (
                    archivedThreads.map(renderArchivedThread)
                  )}
                </div>
              ) : null}
            </div>

            {ungroupedThreads.length > 0 ? (
              <div className="sidebar-section">
                <div className="sidebar-section-label">
                  <span>最近会话</span>
                  <span className="thread-count">{ungroupedThreads.length}</span>
                </div>
                <div className="thread-list" role="list">
                  {ungroupedThreads.map(renderThread)}
                </div>
              </div>
            ) : null}
          </>
        )}
      </OverlayScroll>

      <div className="sidebar-bottom">
        <button
          type="button"
          className={`account-row status-${statusTone(status)}`}
          onClick={onOpenSettings}
          title={status.error || statusLabel(status)}
        >
          <img src="./icon.png" alt="" className="account-avatar" />
          <span className="account-copy">
            <strong>{statusLabel(status)}</strong>
            <span>{connected ? status.version || '本地工作台' : '点击打开设置'}</span>
          </span>
          <Settings size={16} className="account-gear" />
        </button>
      </div>
    </aside>
  )
}
