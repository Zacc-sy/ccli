import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  Loader2,
  MoreHorizontal,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Search,
  SquareTerminal,
  Upload,
  X,
  type LucideIcon
} from 'lucide-react'
import type { JSX } from 'react'
import type {
  CommandExecResponse,
  FsReadDirectoryResponse,
  FsReadFileResponse
} from '@shared/protocol'
import { errorMessage } from '../lib/format'

type WorkspaceTabType = 'launcher' | 'terminal' | 'page' | 'file' | 'slides'

interface WorkspaceTab {
  id: string
  type: WorkspaceTabType
  title: string
  url?: string
  query?: string
}

interface WorkspacePanelProps {
  cwd: string
  onClose: () => void
  onInsertPrompt?: (text: string) => void
  open?: boolean
}

interface FileNode {
  name: string
  path: string
  isDirectory: boolean
  isFile: boolean
}

function base64Encode(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64Decode(base64: string): string {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new TextDecoder().decode(bytes)
}

/* -------------------------------------------------------------------------- */
/* Terminal                                                                    */
/* -------------------------------------------------------------------------- */

function TerminalTab({ cwd }: { cwd: string }): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const processIdRef = useRef('')
  const unsubscribeRef = useRef<(() => void) | null>(null)
  const [status, setStatus] = useState<'starting' | 'running' | 'exited' | 'error'>('starting')
  const [error, setError] = useState('')

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: '"SF Mono", ui-monospace, Menlo, Consolas, monospace',
      scrollback: 10000,
      theme: {
        background: '#1e1e1e',
        foreground: '#d4d4d4',
        cursor: '#ffffff'
      }
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(container)
    try {
      fit.fit()
    } catch {
      // The container may not have a size yet; the resize observer will fit later.
    }
    terminalRef.current = terminal
    fitRef.current = fit

    const processId = `term-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    processIdRef.current = processId

    const unsubscribe = window.ccli.onEvent((event) => {
      if (event.type !== 'notification') return
      if (event.notification.method !== 'command/exec/outputDelta') return
      const params = event.notification.params as {
        processId?: string
        deltaBase64?: string
      }
      if (params.processId !== processId || !params.deltaBase64) return
      try {
        terminal.write(base64Decode(params.deltaBase64))
      } catch {
        // Ignore malformed chunks.
      }
    })
    unsubscribeRef.current = unsubscribe

    terminal.onData((data) => {
      try {
        void window.ccli.rpc('command/exec/write', {
          processId,
          deltaBase64: base64Encode(data)
        }).catch(() => undefined)
      } catch {
        // Ignore encoding failures.
      }
    })

    const shell = '/bin/zsh'
    setStatus('starting')
    void window.ccli
      .rpc<CommandExecResponse>('command/exec', {
        command: [shell, '-l'],
        processId,
        tty: true,
        streamStdin: true,
        streamStdoutStderr: true,
        cwd: cwd || undefined,
        size: { rows: terminal.rows, cols: terminal.cols },
        disableTimeout: true,
        sandboxPolicy: {
          type: 'workspaceWrite',
          writableRoots: cwd ? [cwd] : [],
          networkAccess: true
        }
      })
      .then((result) => {
        setStatus('exited')
        terminal.write(`\r\n\x1b[90m[进程退出：${result.exitCode}]\x1b[0m\r\n`)
      })
      .catch((err) => {
        const message = errorMessage(err, '无法启动终端')
        setStatus('error')
        setError(message)
        terminal.write(`\r\n\x1b[31m[${message}]\x1b[0m\r\n`)
      })

    const observer = new ResizeObserver(() => {
      try {
        fit.fit()
        void window.ccli.rpc('command/exec/resize', {
          processId,
          size: { rows: terminal.rows, cols: terminal.cols }
        }).catch(() => undefined)
      } catch {
        // Ignore fit failures.
      }
    })
    observer.observe(container)
    setStatus('running')

    return () => {
      observer.disconnect()
      unsubscribe()
      void window.ccli.rpc('command/exec/terminate', { processId }).catch(() => undefined)
      terminal.dispose()
      terminalRef.current = null
      fitRef.current = null
    }
  }, [cwd])

  return (
    <div className="workspace-terminal">
      <div className="workspace-terminal-bar">
        <span>zsh · {cwd}</span>
        <span className={`workspace-terminal-status is-${status}`}>
          {status === 'running' ? '运行中' : status === 'starting' ? '启动中' : status === 'exited' ? '已退出' : '错误'}
        </span>
      </div>
      {error ? <div className="workspace-inline-error">{error}</div> : null}
      <div ref={containerRef} className="workspace-terminal-screen" />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

function PageTab({ url }: { url: string }): JSX.Element {
  const [input, setInput] = useState(url)
  const [currentUrl, setCurrentUrl] = useState(url)
  const [loading, setLoading] = useState(false)
  const webviewRef = useRef<any>(null)

  const navigate = (): void => {
    let next = input.trim()
    if (!next) return
    if (!/^[a-z][a-z0-9+.-]*:/i.test(next)) next = `https://${next}`
    setCurrentUrl(next)
    setLoading(true)
  }

  return (
    <div className="workspace-page">
      <div className="workspace-page-bar">
        <button
          type="button"
          className="icon-button small"
          onClick={() => webviewRef.current?.goBack?.()}
          aria-label="后退"
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          className="icon-button small"
          onClick={() => {
            setLoading(true)
            webviewRef.current?.reload?.()
          }}
          aria-label="刷新"
        >
          {loading ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
        </button>
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              navigate()
            }
          }}
          placeholder="输入 URL 或本地开发服务器地址"
          spellCheck={false}
        />
        <button type="button" className="button subtle small" onClick={navigate}>
          打开
        </button>
      </div>
      <div className="workspace-webview-wrap">
        {createElement('webview', {
          key: currentUrl,
          ref: webviewRef,
          src: currentUrl,
          allowpopups: 'false',
          style: { width: '100%', height: '100%', border: 'none' },
          onLoad: () => setLoading(false)
        })}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* File                                                                        */
/* -------------------------------------------------------------------------- */

function FileTab({ cwd, initialQuery = '' }: { cwd: string; initialQuery?: string }): JSX.Element {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([cwd]))
  const [filter, setFilter] = useState(initialQuery)
  const [dirs, setDirs] = useState<Record<string, FileNode[]>>({})
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set())
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loadingFile, setLoadingFile] = useState(false)
  const [saving, setSaving] = useState(false)
  const [binary, setBinary] = useState(false)
  const [error, setError] = useState('')

  const loadDir = useCallback(async (path: string): Promise<void> => {
    setLoadingDirs((previous) => new Set(previous).add(path))
    try {
      const response = await window.ccli.rpc<FsReadDirectoryResponse>('fs/readDirectory', { path })
      const entries = (response?.entries ?? [])
        .map((entry) => ({
          name: entry.fileName,
          path: `${path.replace(/[\\/]+$/, '')}/${entry.fileName}`,
          isDirectory: entry.isDirectory,
          isFile: entry.isFile
        }))
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
          return a.name.localeCompare(b.name)
        })
      setDirs((previous) => ({ ...previous, [path]: entries }))
    } catch (err) {
      setError(errorMessage(err, '读取目录失败'))
    } finally {
      setLoadingDirs((previous) => {
        const next = new Set(previous)
        next.delete(path)
        return next
      })
    }
  }, [])

  useEffect(() => {
    setExpanded(new Set([cwd]))
    setDirs({})
    setSelectedPath(null)
    setContent('')
    setSavedContent('')
    void loadDir(cwd)
  }, [cwd, loadDir])

  const toggleDir = (path: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
        if (!dirs[path]) void loadDir(path)
      }
      return next
    })
  }

  const openFile = async (path: string): Promise<void> => {
    setSelectedPath(path)
    setLoadingFile(true)
    setBinary(false)
    setError('')
    try {
      const response = await window.ccli.rpc<FsReadFileResponse>('fs/readFile', { path })
      const bytes = Uint8Array.from(atob(response.dataBase64), (char) => char.charCodeAt(0))
      if (bytes.includes(0)) {
        setBinary(true)
        setContent('')
        setSavedContent('')
        return
      }
      const text = new TextDecoder().decode(bytes)
      setContent(text)
      setSavedContent(text)
    } catch (err) {
      setError(errorMessage(err, '读取文件失败'))
    } finally {
      setLoadingFile(false)
    }
  }

  const saveFile = async (): Promise<void> => {
    if (!selectedPath) return
    setSaving(true)
    setError('')
    try {
      await window.ccli.rpc('fs/writeFile', {
        path: selectedPath,
        dataBase64: base64Encode(content)
      })
      setSavedContent(content)
    } catch (err) {
      setError(errorMessage(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const renderTree = (path: string, depth: number): JSX.Element[] => {
    const needle = filter.trim().toLowerCase()
    const entries = (dirs[path] ?? []).filter(
      (entry) => !needle || entry.name.toLowerCase().includes(needle)
    )
    return entries.map((entry) => {
      if (entry.isDirectory) {
        const isOpen = expanded.has(entry.path)
        return (
          <div key={entry.path}>
            <button
              type="button"
              className="file-tree-row"
              style={{ paddingLeft: 8 + depth * 14 }}
              onClick={() => toggleDir(entry.path)}
            >
              {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <Folder size={13} />
              <span>{entry.name}</span>
              {loadingDirs.has(entry.path) ? <Loader2 size={11} className="spin" /> : null}
            </button>
            {isOpen ? renderTree(entry.path, depth + 1) : null}
          </div>
        )
      }
      return (
        <button
          key={entry.path}
          type="button"
          className={`file-tree-row file-row ${selectedPath === entry.path ? 'is-active' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => void openFile(entry.path)}
        >
          <FileText size={13} />
          <span>{entry.name}</span>
        </button>
      )
    })
  }

  const dirty = content !== savedContent

  return (
    <div className="workspace-file">
      {error ? (
        <div className="workspace-inline-error" role="alert">
          {error}
          <button type="button" className="plugin-notice-close" onClick={() => setError('')} aria-label="关闭">
            <X size={12} />
          </button>
        </div>
      ) : null}
      <div className="file-tree">
        <div className="file-tree-search">
          <Search size={12} aria-hidden="true" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="搜索文件"
            aria-label="搜索文件"
            spellCheck={false}
          />
        </div>
        <button
          type="button"
          className="file-tree-row"
          style={{ paddingLeft: 8 }}
          onClick={() => toggleDir(cwd)}
        >
          {expanded.has(cwd) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <FolderOpen size={13} />
          <span>{cwd}</span>
        </button>
        {expanded.has(cwd) ? renderTree(cwd, 1) : null}
      </div>
      <div className="file-editor-wrap">
        <div className="file-editor-bar">
          <span className="file-editor-path" title={selectedPath ?? ''}>
            {selectedPath ?? '选择一个文件查看'}
          </span>
          {selectedPath ? (
            <button
              type="button"
              className="button subtle small"
              onClick={() => void saveFile()}
              disabled={saving || binary || !dirty}
            >
              {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
              保存
            </button>
          ) : null}
        </div>
        {loadingFile ? (
          <div className="workspace-loading"><Loader2 size={16} className="spin" /><span>正在读取文件…</span></div>
        ) : binary ? (
          <div className="workspace-loading">二进制文件，暂不支持预览。</div>
        ) : selectedPath ? (
          <textarea
            className="file-editor"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            spellCheck={false}
          />
        ) : (
          <div className="workspace-loading">从上方文件树选择文件。</div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Slides                                                                      */
/* -------------------------------------------------------------------------- */

function SlidesTab({
  cwd,
  onInsertPrompt
}: {
  cwd: string
  onInsertPrompt?: (text: string) => void
}): JSX.Element {
  const [filePath, setFilePath] = useState<string | null>(null)
  const [slides, setSlides] = useState<string[][]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const pickFile = async (): Promise<void> => {
    const file = await window.ccli.chooseFile([{ name: 'PowerPoint', extensions: ['pptx'] }])
    if (!file) return
    setFilePath(file)
    setLoading(true)
    setError('')
    try {
      const list = await window.ccli.rpc<CommandExecResponse>('command/exec', {
        command: ['unzip', '-Z1', file],
        cwd: cwd || undefined
      })
      const names = list.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^ppt\/slides\/slide\d+\.xml$/.test(line))
        .sort((a, b) => {
          const left = Number(a.match(/(\d+)/)?.[1] ?? 0)
          const right = Number(b.match(/(\d+)/)?.[1] ?? 0)
          return left - right
        })
      const result: string[][] = []
      for (const name of names) {
        const response = await window.ccli.rpc<CommandExecResponse>('command/exec', {
          command: ['unzip', '-p', file, name],
          cwd: cwd || undefined
        })
        const lines = Array.from(response.stdout.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
          .map((match) =>
            match[1]
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
          )
          .filter((line) => line.trim().length > 0)
        result.push(lines)
      }
      setSlides(result)
    } catch (err) {
      setError(errorMessage(err, '读取 PPTX 失败'))
      setSlides([])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="workspace-slides">
      <div className="workspace-slides-bar">
        <button type="button" className="button subtle small" onClick={() => void pickFile()}>
          <Upload size={13} />
          选择 PPTX
        </button>
        {filePath ? (
          <span className="workspace-slides-path" title={filePath}>
            {filePath}
          </span>
        ) : null}
        {filePath && onInsertPrompt ? (
          <button
            type="button"
            className="button subtle small"
            onClick={() => onInsertPrompt(`请帮我编辑这个 PPTX：${filePath}`)}
          >
            用 Codex 编辑
          </button>
        ) : null}
      </div>
      {loading ? (
        <div className="workspace-loading"><Loader2 size={16} className="spin" /><span>正在读取幻灯片…</span></div>
      ) : error ? (
        <div className="workspace-inline-error" role="alert">{error}</div>
      ) : slides.length === 0 ? (
        <div className="workspace-loading">选择一个 .pptx 文件预览其中的文字。</div>
      ) : (
        <div className="workspace-slide-list">
          {slides.map((lines, index) => (
            <div className="workspace-slide-card" key={index}>
              <div className="workspace-slide-number">第 {index + 1} 页</div>
              <div className="workspace-slide-text">
                {lines.length > 0 ? (
                  lines.map((line, lineIndex) => <p key={lineIndex}>{line}</p>)
                ) : (
                  <span className="workspace-slide-empty">（无文本）</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Panel                                                                       */
/* -------------------------------------------------------------------------- */

const TAB_ICONS: Record<WorkspaceTabType, LucideIcon> = {
  launcher: Plus,
  terminal: SquareTerminal,
  page: Globe,
  file: FolderOpen,
  slides: Presentation
}

const TAB_TITLES: Record<WorkspaceTabType, string> = {
  launcher: '新标签页',
  terminal: '终端',
  page: '新标签页',
  file: '文件',
  slides: '幻灯片'
}

function createTabId(): string {
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

type LauncherOpen = (
  type: WorkspaceTabType,
  payload?: { url?: string; query?: string }
) => void

function LauncherTab({ onOpen }: { onOpen: LauncherOpen }): JSX.Element {
  const [query, setQuery] = useState('')

  const isUrl = (value: string): boolean =>
    /^(https?:\/\/|localhost:|127\.0\.0\.1:|\d+\.\d+\.\d+\.\d+)/i.test(value) ||
    /^[^\s]+\.[^\s]+$/.test(value)

  const submit = (): void => {
    const value = query.trim()
    if (!value) return
    if (isUrl(value)) {
      let url = value
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`
      onOpen('page', { url })
    } else {
      onOpen('file', { query: value })
    }
  }

  return (
    <div className="workspace-launcher">
      <div className="workspace-launcher-search">
        <Search size={18} aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submit()
            }
          }}
          placeholder="搜索文件或输入 URL"
          aria-label="搜索文件或输入 URL"
          spellCheck={false}
          autoFocus
        />
      </div>

      <div className="workspace-launcher-section">
        <div className="workspace-launcher-heading">
          <span>打开</span>
          <button type="button" className="icon-button small" title="更多" aria-label="更多">
            <MoreHorizontal size={15} />
          </button>
        </div>
        <div className="workspace-launcher-grid">
          <button type="button" className="workspace-launcher-card" onClick={() => onOpen('terminal')}>
            <SquareTerminal size={24} />
            <span>终端</span>
          </button>
          <button type="button" className="workspace-launcher-card" onClick={() => onOpen('page')}>
            <Globe size={24} />
            <span>页面</span>
          </button>
          <button type="button" className="workspace-launcher-card" onClick={() => onOpen('file')}>
            <FolderOpen size={24} />
            <span>文件</span>
          </button>
          <button type="button" className="workspace-launcher-card" onClick={() => onOpen('slides')}>
            <Presentation size={24} />
            <span>幻灯片</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export function WorkspacePanel({
  cwd,
  onClose,
  onInsertPrompt,
  open = true
}: WorkspacePanelProps): JSX.Element {
  const initialTabIdRef = useRef(createTabId())
  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => [
    { id: initialTabIdRef.current, type: 'launcher', title: '新标签页' }
  ])
  const [activeId, setActiveId] = useState<string>(initialTabIdRef.current)
  const [width, setWidth] = useState(560)
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null)

  const openFromLauncher: LauncherOpen = (type, payload) => {
    setTabs((previous) => {
      const index = previous.findIndex((tab) => tab.id === activeId)
      if (index >= 0 && previous[index].type === 'launcher') {
        const next = [...previous]
        next[index] = {
          ...previous[index],
          type,
          title: TAB_TITLES[type],
          ...(payload?.url !== undefined ? { url: payload.url } : {}),
          ...(payload?.query !== undefined ? { query: payload.query } : {})
        }
        return next
      }
      return [
        ...previous,
        {
          id: createTabId(),
          type,
          title: TAB_TITLES[type],
          ...(payload?.url !== undefined ? { url: payload.url } : {}),
          ...(payload?.query !== undefined ? { query: payload.query } : {})
        }
      ]
    })
  }

  const addLauncherTab = (): void => {
    const id = createTabId()
    setTabs((previous) => [...previous, { id, type: 'launcher', title: '新标签页' }])
    setActiveId(id)
  }

  const closeTab = (id: string): void => {
    setTabs((previous) => {
      const index = previous.findIndex((tab) => tab.id === id)
      const next = previous.filter((tab) => tab.id !== id)
      if (next.length === 0) {
        onClose()
        return []
      }
      if (id === activeId) {
        setActiveId(next[Math.max(0, index - 1)].id)
      }
      return next
    })
  }

  const startResize = (event: React.MouseEvent): void => {
    event.preventDefault()
    resizeRef.current = { startX: event.clientX, startWidth: width }
  }

  useEffect(() => {
    const onMove = (event: MouseEvent): void => {
      if (!resizeRef.current) return
      const delta = resizeRef.current.startX - event.clientX
      setWidth(Math.min(920, Math.max(340, resizeRef.current.startWidth + delta)))
    }
    const onUp = (): void => {
      resizeRef.current = null
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? null

  useEffect(() => {
    if (open && tabs.length === 0) {
      const id = createTabId()
      setTabs([{ id, type: 'launcher', title: '新标签页' }])
      setActiveId(id)
    }
  }, [open, tabs.length])

  return (
    <aside className={`workspace-panel ${open ? '' : 'is-hidden'}`} style={{ width }}>
      <div className="workspace-resize-handle" onMouseDown={startResize} />
      <div className="workspace-tabbar">
        <div className="workspace-tabs" role="tablist">
          {tabs.map((tab) => {
            const Icon = TAB_ICONS[tab.type]
            const active = tab.id === activeId
            return (
              <div
                key={tab.id}
                role="tab"
                tabIndex={0}
                aria-selected={active}
                className={`workspace-tab-pill ${active ? 'is-active' : ''}`}
                onClick={() => setActiveId(tab.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setActiveId(tab.id)
                  }
                }}
              >
                <Icon size={13} />
                <span>{tab.title}</span>
                <button
                  type="button"
                  className="workspace-tab-close"
                  aria-label={`关闭 ${tab.title}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    closeTab(tab.id)
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            )
          })}
        </div>
        <button
          type="button"
          className="workspace-newtab"
          onClick={addLauncherTab}
          title="新标签页"
          aria-label="新标签页"
        >
          <Plus size={16} />
        </button>
      </div>

      <div className="workspace-body">
        {activeTab?.type === 'launcher' ? <LauncherTab onOpen={openFromLauncher} /> : null}
        {activeTab?.type === 'terminal' ? <TerminalTab cwd={cwd} /> : null}
        {activeTab?.type === 'page' ? <PageTab url={activeTab.url ?? 'about:blank'} /> : null}
        {activeTab?.type === 'file' ? <FileTab cwd={cwd} initialQuery={activeTab.query ?? ''} /> : null}
        {activeTab?.type === 'slides' ? <SlidesTab cwd={cwd} onInsertPrompt={onInsertPrompt} /> : null}
      </div>
    </aside>
  )
}
