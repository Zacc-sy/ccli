import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import type {
  AppSettings,
  BootstrapData,
  CodexModel,
  CodexNotification,
  CodexStatus,
  ServerRequest,
  ThreadListResponse,
  ThreadResumeResponse,
  ThreadSummary,
  TurnStartResponse
} from '@shared/protocol'
import { sandboxModeToTurnPolicy } from '@shared/policy'
import { ApprovalDialog } from './components/ApprovalDialog'
import { ChatView } from './components/ChatView'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar } from './components/Sidebar'
import type { GlobalNotice, SessionConfig } from './types'
import { createClientId, errorMessage } from './lib/format'
import {
  buildInitialConfig,
  resolveSessionConfigFromThread
} from './lib/model-config'
import {
  addOptimisticUserMessage,
  applyNotification,
  createEmptyThreadState,
  getActiveTurn,
  migrateOptimisticTurn,
  normalizeResumeResponse,
  removeOptimisticUserMessage,
  removeTurn,
  type UiThreadState
} from './lib/thread-state'

const DRAFT_ID = '__draft__'
const SIDEBAR_KEY = 'ccli-dsh.sidebarCollapsed'
const THREAD_PAGE_SIZE = 100

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

function platformLabel(platform: string): string {
  if (platform === 'darwin') return 'macOS'
  if (platform === 'win32') return 'Windows'
  if (platform === 'linux') return 'Linux'
  return platform || '未知平台'
}

export function App(): JSX.Element {
  const [booted, setBooted] = useState(false)
  const [status, setStatus] = useState<CodexStatus>({ state: 'disconnected' })
  const [models, setModels] = useState<CodexModel[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [appVersion, setAppVersion] = useState('')
  const [platform, setPlatform] = useState('')
  const [defaultCwd, setDefaultCwd] = useState('')
  const [threads, setThreads] = useState<ThreadSummary[]>([])
  const [currentThreadId, setCurrentThreadId] = useState<string | null>(null)
  const [threadState, setThreadState] = useState<UiThreadState>(() =>
    createEmptyThreadState(DRAFT_ID, '')
  )
  const [config, setConfig] = useState<SessionConfig>({
    cwd: '',
    model: null,
    effort: '',
    sandbox: 'workspace-write',
    approval: 'on-request'
  })
  const [composerValue, setComposerValue] = useState('')
  const [reconnecting, setReconnecting] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const [pendingRequests, setPendingRequests] = useState<ServerRequest[]>([])
  const [toasts, setToasts] = useState<GlobalNotice[]>([])
  const [loadingThreadId, setLoadingThreadId] = useState<string | null>(null)

  const threadIdRef = useRef<string | null>(null)
  const pendingTurnIdRef = useRef<string | null>(null)
  const refreshTimerRef = useRef<number | null>(null)

  const addToast = useCallback((message: string, level: 'warning' | 'error' = 'error'): void => {
    const id = `toast:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
    setToasts((previous) => [...previous, { id, level, message }].slice(-4))
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((toast) => toast.id !== id))
    }, 6000)
  }, [])

  const applyBootstrap = useCallback((data: BootstrapData): void => {
    setStatus(data.status)
    setModels(data.models)
    setSettings(data.settings)
    setDefaultCwd(data.defaultCwd)
    setAppVersion(data.appVersion)
    setPlatform(data.platform)
  }, [])

  const refreshThreads = useCallback(async (): Promise<void> => {
    try {
      const response = await window.ccli.rpc<ThreadListResponse>('thread/list', {
        limit: THREAD_PAGE_SIZE,
        sortKey: 'updated_at',
        sortDirection: 'desc'
      })
      const data = Array.isArray(response?.data) ? response.data : []
      const seen = new Set<string>()
      const unique: ThreadSummary[] = []
      for (const thread of data) {
        if (!thread || typeof thread.id !== 'string' || seen.has(thread.id)) continue
        seen.add(thread.id)
        unique.push(thread)
      }
      setThreads(unique)
    } catch {
      // Thread list is best-effort; the chat itself still works without it.
    }
  }, [])

  const scheduleRefreshThreads = useCallback((): void => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current)
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null
      void refreshThreads()
    }, 800)
  }, [refreshThreads])

  useEffect(() => {
    let disposed = false
    void (async () => {
      try {
        const data = await window.ccli.bootstrap()
        if (disposed) return
        applyBootstrap(data)
        const initialConfig = buildInitialConfig(data)
        setConfig(initialConfig)
        setThreadState(
          createEmptyThreadState(DRAFT_ID, initialConfig.cwd, initialConfig.model)
        )
        void refreshThreads()
      } catch (error) {
        if (!disposed) addToast(errorMessage(error), 'error')
      } finally {
        if (!disposed) setBooted(true)
      }
    })()
    return () => {
      disposed = true
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
    }
  }, [applyBootstrap, refreshThreads, addToast])

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? '1' : '0')
    } catch {
      // localStorage may be unavailable; the sidebar still toggles in memory.
    }
  }, [sidebarCollapsed])

  const handleNotification = useCallback(
    (notification: CodexNotification): void => {
      const params = notification.params as Record<string, unknown>
      if (notification.method === 'turn/started' && pendingTurnIdRef.current) {
        const turn = params.turn
        const turnId =
          turn && typeof turn === 'object' && !Array.isArray(turn)
            ? (turn as { id?: unknown }).id
            : undefined
        if (typeof turnId === 'string') {
          const pendingTurnId = pendingTurnIdRef.current
          pendingTurnIdRef.current = null
          setThreadState((previous) => migrateOptimisticTurn(previous, pendingTurnId, turnId))
        }
      }

      const notificationThreadId =
        typeof params.threadId === 'string' ? params.threadId : null
      if (notificationThreadId && notificationThreadId !== threadIdRef.current) {
        if (
          notification.method === 'turn/completed' ||
          notification.method === 'thread/name/updated'
        ) {
          scheduleRefreshThreads()
        }
        return
      }

      setThreadState((previous) => applyNotification(previous, notification))
      if (
        notification.method === 'turn/completed' ||
        notification.method === 'thread/name/updated'
      ) {
        scheduleRefreshThreads()
      }
    },
    [scheduleRefreshThreads]
  )

  useEffect(() => {
    const unsubscribe = window.ccli.onEvent((event) => {
      switch (event.type) {
        case 'status':
          setStatus(event.status)
          break
        case 'notification':
          handleNotification(event.notification)
          break
        case 'server-request':
          setPendingRequests((previous) => [...previous, event.request])
          break
        case 'server-request-resolved':
          setPendingRequests((previous) =>
            previous.filter((request) => request.id !== event.requestId)
          )
          break
        case 'server-requests-cleared':
          setPendingRequests([])
          break
      }
    })
    return unsubscribe
  }, [handleNotification])

  const handleSend = useCallback(
    async (rawText: string): Promise<void> => {
      const text = rawText.trim()
      if (!text) return
      if (status.state !== 'connected') {
        addToast('Codex 尚未连接，请先连接后再发送。', 'warning')
        return
      }
      if (submitting || switching || stopping) return

      const state = threadState
      const sessionConfig = config
      const clientId = createClientId()
      const input = [{ type: 'text', text, text_elements: [] }]
      const activeTurn = getActiveTurn(state)

      setComposerValue('')
      setSubmitting(true)

      if (activeTurn && state.id !== DRAFT_ID) {
        setThreadState((previous) =>
          addOptimisticUserMessage(previous, activeTurn.id, text, clientId)
        )
        try {
          await window.ccli.rpc('turn/steer', {
            threadId: state.id,
            expectedTurnId: activeTurn.id,
            input,
            clientUserMessageId: clientId
          })
        } catch (error) {
          setThreadState((previous) =>
            removeOptimisticUserMessage(previous, activeTurn.id, clientId)
          )
          setComposerValue(text)
          addToast(errorMessage(error), 'error')
        } finally {
          setSubmitting(false)
        }
        return
      }

      const pendingTurnId = `pending:${clientId}`
      pendingTurnIdRef.current = pendingTurnId
      setThreadState((previous) =>
        addOptimisticUserMessage(previous, pendingTurnId, text, clientId)
      )

      try {
        let threadId = state.id
        if (threadId === DRAFT_ID) {
          const started = await window.ccli.rpc<ThreadResumeResponse>('thread/start', {
            cwd: sessionConfig.cwd,
            ...(sessionConfig.model ? { model: sessionConfig.model } : {}),
            approvalPolicy: sessionConfig.approval,
            sandbox: sessionConfig.sandbox
          })
          threadId = started.thread.id
          threadIdRef.current = threadId
          setCurrentThreadId(threadId)
          setThreadState((previous) => ({ ...previous, id: threadId }))
        }

        const response = await window.ccli.rpc<TurnStartResponse>('turn/start', {
          threadId,
          input,
          clientUserMessageId: clientId,
          ...(sessionConfig.model ? { model: sessionConfig.model } : {}),
          ...(sessionConfig.effort ? { effort: sessionConfig.effort } : {}),
          cwd: sessionConfig.cwd,
          approvalPolicy: sessionConfig.approval,
          sandboxPolicy: sandboxModeToTurnPolicy(sessionConfig.sandbox)
        })

        const turnId = response?.turn?.id
        if (typeof turnId === 'string') {
          const pending = pendingTurnIdRef.current
          pendingTurnIdRef.current = null
          setThreadState((previous) => {
            const migrated = pending
              ? migrateOptimisticTurn(previous, pending, turnId)
              : previous
            return applyNotification(migrated, {
              method: 'turn/started',
              params: { turn: response.turn }
            })
          })
        }
        void refreshThreads()
      } catch (error) {
        pendingTurnIdRef.current = null
        setThreadState((previous) => {
          const withoutMessage = removeOptimisticUserMessage(previous, pendingTurnId, clientId)
          const turn = withoutMessage.turns.find((entry) => entry.id === pendingTurnId)
          return turn && turn.items.length === 0
            ? removeTurn(withoutMessage, pendingTurnId)
            : withoutMessage
        })
        setComposerValue(text)
        addToast(errorMessage(error), 'error')
      } finally {
        setSubmitting(false)
      }
    },
    [status.state, submitting, switching, stopping, threadState, config, addToast, refreshThreads]
  )

  const handleStop = useCallback(async (): Promise<void> => {
    const state = threadState
    if (state.id === DRAFT_ID) return
    const activeTurn = getActiveTurn(state)
    if (!activeTurn) return
    setStopping(true)
    try {
      await window.ccli.rpc('turn/interrupt', {
        threadId: state.id,
        turnId: activeTurn.id
      })
    } catch (error) {
      addToast(errorMessage(error), 'error')
    } finally {
      setStopping(false)
    }
  }, [threadState, addToast])

  const handleSelectThread = useCallback(
    async (threadId: string): Promise<void> => {
      if (threadId === currentThreadId) return
      setSwitching(true)
      setLoadingThreadId(threadId)
      try {
        const response = await window.ccli.rpc<ThreadResumeResponse>('thread/resume', {
          threadId
        })
        const next = normalizeResumeResponse(response)
        setThreadState(next)
        setCurrentThreadId(threadId)
        threadIdRef.current = threadId
        pendingTurnIdRef.current = null
        setComposerValue('')
        setConfig((previous) =>
          resolveSessionConfigFromThread(next, models, previous, defaultCwd)
        )
        if (next.cwd) {
          void window.ccli
            .saveSettings({ lastCwd: next.cwd })
            .then(setSettings)
            .catch(() => undefined)
        }
      } catch (error) {
        addToast(errorMessage(error), 'error')
      } finally {
        setSwitching(false)
        setLoadingThreadId(null)
      }
    },
    [currentThreadId, models, defaultCwd, addToast]
  )

  const handleNewThread = useCallback((): void => {
    setCurrentThreadId(null)
    threadIdRef.current = null
    pendingTurnIdRef.current = null
    setThreadState(createEmptyThreadState(DRAFT_ID, config.cwd, config.model))
    setComposerValue('')
  }, [config.cwd, config.model])

  const handleChooseCwd = useCallback(async (): Promise<void> => {
    try {
      const directory = await window.ccli.chooseDirectory(config.cwd)
      if (!directory) return
      setConfig((previous) => ({ ...previous, cwd: directory }))
      void window.ccli
        .saveSettings({ lastCwd: directory })
        .then(setSettings)
        .catch(() => undefined)
      setCurrentThreadId(null)
      threadIdRef.current = null
      pendingTurnIdRef.current = null
      setThreadState(createEmptyThreadState(DRAFT_ID, directory, config.model))
      setComposerValue('')
    } catch (error) {
      addToast(errorMessage(error), 'error')
    }
  }, [config.cwd, config.model, addToast])

  const handleConfigChange = useCallback(
    (patch: Partial<SessionConfig>): void => {
      setConfig((previous) => ({ ...previous, ...patch }))
      if (patch.cwd) {
        void window.ccli
          .saveSettings({ lastCwd: patch.cwd })
          .then(setSettings)
          .catch(() => undefined)
      }
    },
    []
  )

  const handleReconnect = useCallback(async (): Promise<void> => {
    setReconnecting(true)
    try {
      const data = await window.ccli.reconnect()
      applyBootstrap(data)
      await refreshThreads()
      const activeThreadId = threadIdRef.current
      if (activeThreadId) {
        try {
          const response = await window.ccli.rpc<ThreadResumeResponse>('thread/resume', {
            threadId: activeThreadId
          })
          setThreadState(normalizeResumeResponse(response))
        } catch {
          // Keep the current thread view if the resume after reconnect fails.
        }
      }
    } catch (error) {
      addToast(errorMessage(error), 'error')
    } finally {
      setReconnecting(false)
    }
  }, [applyBootstrap, refreshThreads, addToast])

  const handleChooseExecutable = useCallback(async (): Promise<void> => {
    try {
      const executable = await window.ccli.chooseExecutable(settings?.codexBinary)
      if (!executable) return
      const next = await window.ccli.saveSettings({ codexBinary: executable })
      setSettings(next)
      addToast('已更新 Codex CLI 路径，正在重新连接…', 'warning')
      await handleReconnect()
    } catch (error) {
      addToast(errorMessage(error), 'error')
    }
  }, [settings, handleReconnect, addToast])

  const handleSaveBinary = useCallback(
    async (path: string): Promise<void> => {
      try {
        const next = await window.ccli.saveSettings({ codexBinary: path.trim() })
        setSettings(next)
        setSettingsOpen(false)
        await handleReconnect()
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [handleReconnect, addToast]
  )

  const handleRespondRequest = useCallback(
    async (request: ServerRequest, result: unknown): Promise<void> => {
      try {
        await window.ccli.respondServerRequest(request.id, result)
        setPendingRequests((previous) =>
          previous.filter((entry) => entry.id !== request.id)
        )
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [addToast]
  )

  const handleRejectRequest = useCallback(
    async (request: ServerRequest, message: string): Promise<void> => {
      try {
        await window.ccli.rejectServerRequest(request.id, message)
        setPendingRequests((previous) =>
          previous.filter((entry) => entry.id !== request.id)
        )
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [addToast]
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        handleNewThread()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleNewThread])

  const navigationDisabled = switching || submitting || stopping

  const activeRequest = pendingRequests[0] ?? null

  if (!booted) {
    return (
      <div className="app-loading" role="status">
        <span className="app-loading-spinner" aria-hidden="true" />
        <span>正在连接本地 Codex CLI…</span>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <Sidebar
        collapsed={sidebarCollapsed}
        threads={threads}
        currentThreadId={currentThreadId}
        currentCwd={config.cwd}
        status={status}
        loadingThreadId={loadingThreadId}
        navigationDisabled={navigationDisabled}
        onToggleCollapsed={() => setSidebarCollapsed((previous) => !previous)}
        onNewThread={handleNewThread}
        onSelectThread={(threadId) => void handleSelectThread(threadId)}
        onChooseCwd={() => void handleChooseCwd()}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <ChatView
        threadState={threadState}
        config={config}
        models={models}
        status={status}
        composerValue={composerValue}
        reconnecting={reconnecting}
        switching={switching}
        submitting={submitting}
        stopping={stopping}
        onComposerChange={setComposerValue}
        onSend={() => void handleSend(composerValue)}
        onStop={() => void handleStop()}
        onPrompt={(text) => void handleSend(text)}
        onReconnect={() => void handleReconnect()}
        onOpenSettings={() => setSettingsOpen(true)}
        onConfigChange={handleConfigChange}
      />
      {settingsOpen && settings ? (
        <SettingsModal
          settings={settings}
          status={status}
          appVersion={appVersion}
          platform={platformLabel(platform)}
          busy={reconnecting}
          onClose={() => setSettingsOpen(false)}
          onChooseExecutable={() => void handleChooseExecutable()}
          onSaveBinary={handleSaveBinary}
          onReconnect={() => void handleReconnect()}
        />
      ) : null}
      {activeRequest ? (
        <ApprovalDialog
          request={activeRequest}
          threadState={threadState}
          onRespond={(result) => void handleRespondRequest(activeRequest, result)}
          onReject={(message) => void handleRejectRequest(activeRequest, message)}
        />
      ) : null}
      {toasts.length > 0 ? (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast toast-${toast.level}`} role={toast.level === 'error' ? 'alert' : 'status'}>
              <span className="toast-dot" aria-hidden="true" />
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
