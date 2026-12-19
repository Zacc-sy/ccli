import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { PanelLeftClose, PanelLeftOpen, PanelRight, PanelRightClose, Search } from 'lucide-react'
import type {
  AppSettings,
  BootstrapData,
  CodexModel,
  CodexNotification,
  CodexProfileInfo,
  CodexStatus,
  FsReadDirectoryResponse,
  ModelConfigPatch,
  ModelProviderSummary,
  ServerRequest,
  SkillMetadata,
  SkillsListResponse,
  ThreadListResponse,
  ThreadGoalInfo,
  ThreadSectionInfo,
  ThreadSectionListResponse,
  ThreadResumeResponse,
  ThreadSummary,
  TurnStartResponse
} from '@shared/protocol'
import { sandboxModeToTurnPolicy } from '@shared/policy'
import { ApprovalDialog } from './components/ApprovalDialog'
import { ChatView } from './components/ChatView'
import { SettingsModal, type SettingsSection } from './components/SettingsModal'
import { WorkspacePanel } from './components/WorkspacePanel'
import { Sidebar } from './components/Sidebar'
import type {
  ComposerAttachment,
  ComposerMention,
  ComposerSkill,
  ComposerTextAttachment,
  GlobalNotice,
  SessionConfig
} from './types'
import { createClientId, errorMessage, getBaseName } from './lib/format'
import {
  buildInitialConfig,
  getDefaultModel,
  normalizeEffortForModel,
  resolveSessionConfigFromThread
} from './lib/model-config'
import {
  addOptimisticUserMessage,
  applyNotification,
  createEmptyThreadState,
  getActiveTurn,
  getThreadTitle,
  migrateOptimisticTurn,
  normalizeResumeResponse,
  removeOptimisticUserMessage,
  removeTurn,
  type UiThreadState
} from './lib/thread-state'

const DRAFT_ID = '__draft__'
const SIDEBAR_KEY = 'ccli-dsh.sidebarCollapsed'
const THREAD_PAGE_SIZE = 100

function defaultModelForProvider(
  providerId: string,
  configModel: string | null,
  configProvider: string | null,
  profiles: CodexProfileInfo[]
): string {
  if (providerId === configProvider && configModel) return configModel
  const profile = profiles.find(
    (entry) => entry.modelProvider === providerId && entry.model
  )
  return profile?.model ?? ''
}

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

function normalizeCwd(value: string | null | undefined): string {
  return (value ?? '').replace(/[\\/]+$/, '')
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
  const [providers, setProviders] = useState<ModelProviderSummary[]>([])
  const [providerCatalog, setProviderCatalog] = useState<Record<string, CodexModel[]>>({})
  const [profiles, setProfiles] = useState<CodexProfileInfo[]>([])
  const [currentProfileId, setCurrentProfileId] = useState('default')
  const [configModel, setConfigModel] = useState<string | null>(null)
  const [configProvider, setConfigProvider] = useState<string | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [appVersion, setAppVersion] = useState('')
  const [platform, setPlatform] = useState('')
  const [defaultCwd, setDefaultCwd] = useState('')
  const [threads, setThreads] = useState<ThreadSummary[]>([])
  const [archivedThreads, setArchivedThreads] = useState<ThreadSummary[]>([])
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [currentThreadId, setCurrentThreadId] = useState<string | null>(null)
  const [threadState, setThreadState] = useState<UiThreadState>(() =>
    createEmptyThreadState(DRAFT_ID, '')
  )
  const [config, setConfig] = useState<SessionConfig>({
    cwd: '',
    model: null,
    modelProvider: null,
    effort: '',
    sandbox: 'workspace-write',
    approval: 'on-request'
  })
  const [composerValue, setComposerValue] = useState('')
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([])
  const [selectedSkills, setSelectedSkills] = useState<ComposerSkill[]>([])
  const [skills, setSkills] = useState<SkillMetadata[]>([])
  const [mentionFiles, setMentionFiles] = useState<ComposerMention[]>([])
  const [selectedMentions, setSelectedMentions] = useState<ComposerMention[]>([])
  const [textAttachments, setTextAttachments] = useState<ComposerTextAttachment[]>([])
  const [threadGoal, setThreadGoal] = useState<ThreadGoalInfo | null>(null)
  const [sections, setSections] = useState<ThreadSectionInfo[]>([])
  const [reconnecting, setReconnecting] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('model')
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const [searchOpen, setSearchOpen] = useState(false)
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
    setProviders(Array.isArray(data.providers) ? data.providers : [])
    setProviderCatalog(data.providerCatalog ?? {})
    setProfiles(Array.isArray(data.profiles) ? data.profiles : [])
    setCurrentProfileId(data.currentProfileId || 'default')
    setConfigModel(data.configModel ?? null)
    setConfigProvider(data.configProvider ?? null)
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
        sortDirection: 'desc',
        // Empty array = include threads from every provider. Without this the
        // app-server only returns sessions recorded under the default provider,
        // which hides Z.ai / DeepSeek / Kimi sessions from the sidebar.
        modelProviders: []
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

  const refreshArchivedThreads = useCallback(async (): Promise<void> => {
    try {
      const response = await window.ccli.rpc<ThreadListResponse>('thread/list', {
        limit: THREAD_PAGE_SIZE,
        sortKey: 'updated_at',
        sortDirection: 'desc',
        archived: true,
        modelProviders: []
      })
      const data = Array.isArray(response?.data) ? response.data : []
      const seen = new Set<string>()
      const unique: ThreadSummary[] = []
      for (const thread of data) {
        if (!thread || typeof thread.id !== 'string' || seen.has(thread.id)) continue
        seen.add(thread.id)
        unique.push(thread)
      }
      setArchivedThreads(unique)
    } catch {
      // Archived list is best-effort.
    }
  }, [])

  const refreshGoal = useCallback(async (threadId: string): Promise<void> => {
    try {
      const response = await window.ccli.rpc<{ goal?: ThreadGoalInfo | null }>(
        'thread/goal/get',
        { threadId }
      )
      setThreadGoal(response?.goal ?? null)
    } catch {
      setThreadGoal(null)
    }
  }, [])

  const refreshSections = useCallback(async (): Promise<void> => {
    try {
      const response = await window.ccli.rpc<ThreadSectionListResponse>(
        'threadSection/list',
        { limit: 100 }
      )
      setSections(Array.isArray(response?.data) ? response.data : [])
    } catch {
      // Sections are optional; the sidebar still works without them.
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
        const nextConfig = buildInitialConfig(data)
        setConfig(nextConfig)
        setThreadState(
          createEmptyThreadState(DRAFT_ID, nextConfig.cwd, nextConfig.model, nextConfig.modelProvider)
        )
        void refreshThreads()
        void refreshArchivedThreads()
        void refreshSections()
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
  }, [applyBootstrap, refreshThreads, refreshArchivedThreads, refreshSections, addToast])

  useEffect(() => {
    let disposed = false
    const cwds = config.cwd ? [config.cwd] : undefined
    void window.ccli
      .rpc<SkillsListResponse>('skills/list', { cwds })
      .then((response) => {
        if (disposed) return
        const entries = Array.isArray(response?.data) ? response.data : []
        const flat = entries.flatMap((entry) =>
          Array.isArray(entry?.skills) ? entry.skills : []
        )
        setSkills(flat)
      })
      .catch(() => undefined)
    return () => {
      disposed = true
    }
  }, [config.cwd])

  useEffect(() => {
    if (!config.cwd) return
    let disposed = false
    const root = config.cwd.replace(/\/$/, '')
    void window.ccli
      .rpc<FsReadDirectoryResponse>('fs/readDirectory', { path: config.cwd })
      .then((response) => {
        if (disposed) return
        const entries = Array.isArray(response?.entries) ? response.entries : []
        setMentionFiles(
          entries
            .filter((entry) => entry.isFile || entry.isDirectory)
            .slice(0, 200)
            .map((entry) => ({
              name: entry.fileName,
              path: `${root}/${entry.fileName}`,
              isDirectory: entry.isDirectory
            }))
        )
      })
      .catch(() => undefined)
    return () => {
      disposed = true
    }
  }, [config.cwd])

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
      if (notification.method === 'turn/completed' && (document.hidden || !document.hasFocus())) {
        void window.ccli
          .notify('ccli 任务完成', '会话有新回复，点击查看')
          .catch(() => undefined)
      }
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
          notification.method === 'thread/name/updated' ||
          notification.method === 'thread/archived' ||
          notification.method === 'thread/deleted'
        ) {
          scheduleRefreshThreads()
        }
        return
      }

      setThreadState((previous) => applyNotification(previous, notification))
      if (
        notification.method === 'turn/completed' ||
        notification.method === 'thread/name/updated' ||
        notification.method === 'thread/archived' ||
        notification.method === 'thread/deleted'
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

  const addAttachments = useCallback((items: Array<{ name: string; path: string }>): void => {
    setAttachments((previous) => {
      const seen = new Set(previous.map((entry) => entry.path))
      const next = [...previous]
      for (const item of items) {
        if (!item.path || seen.has(item.path)) continue
        seen.add(item.path)
        next.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: item.name || item.path.split('/').pop() || 'image',
          path: item.path,
          kind: 'image'
        })
      }
      return next.slice(0, 10)
    })
  }, [])

  const removeAttachment = useCallback((id: string): void => {
    setAttachments((previous) => previous.filter((entry) => entry.id !== id))
  }, [])

  const addSkill = useCallback((skill: ComposerSkill): void => {
    setSelectedSkills((previous) =>
      previous.some((entry) => entry.path === skill.path) ? previous : [...previous, skill]
    )
  }, [])

  const removeSkill = useCallback((path: string): void => {
    setSelectedSkills((previous) => previous.filter((entry) => entry.path !== path))
  }, [])

  const addMention = useCallback((mention: ComposerMention): void => {
    setSelectedMentions((previous) =>
      previous.some((entry) => entry.path === mention.path) ? previous : [...previous, mention]
    )
  }, [])

  const removeMention = useCallback((path: string): void => {
    setSelectedMentions((previous) => previous.filter((entry) => entry.path !== path))
  }, [])

  const addTextAttachments = useCallback(
    (items: Array<{ name: string; path: string; text: string; truncated: boolean }>): void => {
      setTextAttachments((previous) => {
        const seen = new Set(previous.map((entry) => entry.path))
        const next = [...previous]
        for (const item of items) {
          if (!item.path || seen.has(item.path)) continue
          seen.add(item.path)
          next.push({
            ...item,
            id: `text-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
          })
        }
        return next.slice(0, 10)
      })
    },
    []
  )

  const removeTextAttachment = useCallback((id: string): void => {
    setTextAttachments((previous) => previous.filter((entry) => entry.id !== id))
  }, [])

  const handleSend = useCallback(
    async (
      rawText: string,
      files: ComposerAttachment[] = [],
      skillInputs: ComposerSkill[] = [],
      mentionInputs: ComposerMention[] = [],
      textFiles: ComposerTextAttachment[] = []
    ): Promise<void> => {
      const text = rawText.trim()
      if (
        !text &&
        files.length === 0 &&
        skillInputs.length === 0 &&
        mentionInputs.length === 0 &&
        textFiles.length === 0
      ) {
        return
      }
      if (status.state !== 'connected') {
        addToast('ccli 尚未连接，请先连接后再发送。', 'warning')
        return
      }
      if (submitting || switching || stopping) return

      const state = threadState
      const sessionConfig = config
      const clientId = createClientId()
      const input: Array<Record<string, unknown>> = []
      if (text) {
        input.push({ type: 'text', text, text_elements: [] })
      }
      for (const file of files) {
        input.push({ type: 'localImage', path: file.path })
      }
      for (const skill of skillInputs) {
        input.push({ type: 'skill', name: skill.name, path: skill.path })
      }
      for (const mention of mentionInputs) {
        input.push({ type: 'mention', name: mention.name, path: mention.path })
      }
      for (const file of textFiles) {
        input.push({
          type: 'text',
          text: `--- 附件：${file.name}${file.truncated ? '（内容已截断）' : ''} ---\n${file.text}`,
          text_elements: []
        })
      }
      const activeTurn = getActiveTurn(state)

      if (text) setComposerValue('')
      setSubmitting(true)

      if (activeTurn && state.id !== DRAFT_ID) {
        setThreadState((previous) =>
          addOptimisticUserMessage(previous, activeTurn.id, text, clientId, files)
        )
        try {
          await window.ccli.rpc('turn/steer', {
            threadId: state.id,
            expectedTurnId: activeTurn.id,
            input,
            clientUserMessageId: clientId
          })
          setAttachments([])
          setSelectedSkills([])
          setSelectedMentions([])
          setTextAttachments([])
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
        addOptimisticUserMessage(previous, pendingTurnId, text, clientId, files)
      )

      try {
        let threadId = state.id
        if (threadId === DRAFT_ID) {
          const started = await window.ccli.rpc<ThreadResumeResponse>('thread/start', {
            cwd: sessionConfig.cwd,
            ...(sessionConfig.model ? { model: sessionConfig.model } : {}),
            ...(sessionConfig.modelProvider
              ? { modelProvider: sessionConfig.modelProvider }
              : {}),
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
        setAttachments([])
        setSelectedSkills([])
        setSelectedMentions([])
        setTextAttachments([])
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
    async (threadId: string, force = false): Promise<void> => {
      if (!force && threadId === currentThreadId) return
      setSwitching(true)
      setLoadingThreadId(threadId)
      try {
        const response = await window.ccli.rpc<ThreadResumeResponse>('thread/resume', {
          threadId
        })
        const next = normalizeResumeResponse(response)
        setThreadState(next)
        void refreshGoal(threadId)
        setCurrentThreadId(threadId)
        threadIdRef.current = threadId
        pendingTurnIdRef.current = null
        setComposerValue('')
        const nextConfig = resolveSessionConfigFromThread(next, models, config, defaultCwd)
        setConfig(nextConfig)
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
    [currentThreadId, models, defaultCwd, addToast, refreshGoal]
  )

  const handleNewThread = useCallback((): void => {
    setCurrentThreadId(null)
    threadIdRef.current = null
    setThreadGoal(null)
    pendingTurnIdRef.current = null
    setThreadState(
      createEmptyThreadState(DRAFT_ID, config.cwd, config.model, config.modelProvider)
    )
    setComposerValue('')
  }, [config.cwd, config.model, config.modelProvider])

  const handleSetGoal = useCallback(
    async (objective: string): Promise<void> => {
      if (!currentThreadId) return
      try {
        if (objective) {
          await window.ccli.rpc('thread/goal/set', {
            threadId: currentThreadId,
            objective,
            status: 'active'
          })
        } else {
          await window.ccli.rpc('thread/goal/clear', { threadId: currentThreadId })
        }
        await refreshGoal(currentThreadId)
        addToast(objective ? '已设置会话目标' : '已清除会话目标')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [currentThreadId, refreshGoal, addToast]
  )

  const handleCreateSection = useCallback(
    async (name: string): Promise<void> => {
      const trimmed = name.trim()
      if (!trimmed) return
      try {
        await window.ccli.rpc('threadSection/create', { name: trimmed })
        await refreshSections()
        addToast('已创建分区')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [refreshSections, addToast]
  )

  const handleRenameSection = useCallback(
    async (sectionId: string, name: string): Promise<void> => {
      const trimmed = name.trim()
      if (!trimmed) return
      try {
        await window.ccli.rpc('threadSection/update', { sectionId, name: trimmed })
        await refreshSections()
        await refreshThreads()
        addToast('已重命名分区')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [refreshSections, refreshThreads, addToast]
  )

  const handleDeleteSection = useCallback(
    async (sectionId: string): Promise<void> => {
      const confirmed = window.confirm('确定删除分区？分区内的会话不会被删除，只会移出分区。')
      if (!confirmed) return
      try {
        await window.ccli.rpc('threadSection/delete', { sectionId })
        await refreshSections()
        await refreshThreads()
        addToast('已删除分区')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [refreshSections, refreshThreads, addToast]
  )

  const handleMoveThreadToSection = useCallback(
    async (threadId: string, sectionId: string | null): Promise<void> => {
      try {
        await window.ccli.rpc('thread/section/move', { threadId, sectionId })
        await refreshThreads()
        await refreshSections()
        addToast(sectionId ? '已移动到分区' : '已移出分区')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [refreshSections, refreshThreads, addToast]
  )

  const handleChooseCwd = useCallback(async (): Promise<void> => {
    try {
      const directory = await window.ccli.chooseDirectory(config.cwd)
      if (!directory) return
      setConfig((previous) => ({ ...previous, cwd: directory }))
      const nextProjects = (settings?.projects ?? []).includes(directory)
        ? settings?.projects ?? []
        : [...(settings?.projects ?? []), directory]
      void window.ccli
        .saveSettings({ lastCwd: directory, projects: nextProjects })
        .then(setSettings)
        .catch(() => undefined)
      setCurrentThreadId(null)
      threadIdRef.current = null
      pendingTurnIdRef.current = null
      setThreadState(
        createEmptyThreadState(DRAFT_ID, directory, config.model, config.modelProvider)
      )
      setComposerValue('')
    } catch (error) {
      addToast(errorMessage(error), 'error')
    }
  }, [config.cwd, config.model, config.modelProvider, settings, addToast])

  const handleProviderChange = useCallback(
    (providerId: string): void => {
      const isOpenAi = providerId === 'openai'
      const catalogModel = getDefaultModel(providerCatalog[providerId] ?? [])
      const nextModel = isOpenAi
        ? catalogModel?.model ?? getDefaultModel(models)?.model ?? null
        : settings?.model && settings.providerId === providerId
          ? settings.model
          : catalogModel?.model ??
            (defaultModelForProvider(providerId, configModel, configProvider, profiles) || null)
      const nextEffort = isOpenAi
        ? normalizeEffortForModel(
            getDefaultModel(models),
            getDefaultModel(models)?.defaultReasoningEffort ?? ''
          )
        : profiles.find((entry) => entry.modelProvider === providerId)?.reasoningEffort ?? 'high'
      setConfig((previous) => ({
        ...previous,
        modelProvider: providerId,
        model: nextModel,
        effort: nextEffort
      }))
      setCurrentThreadId(null)
      threadIdRef.current = null
      pendingTurnIdRef.current = null
      setThreadState(createEmptyThreadState(DRAFT_ID, config.cwd, nextModel, providerId))
      setComposerValue('')
    },
    [models, providerCatalog, settings, config.cwd, configModel, configProvider, profiles]
  )

  const resetToDraft = useCallback(
    (cwd: string): void => {
      setConfig((previous) => ({ ...previous, cwd }))
      setCurrentThreadId(null)
      threadIdRef.current = null
      pendingTurnIdRef.current = null
      setThreadState(createEmptyThreadState(DRAFT_ID, cwd, config.model, config.modelProvider))
      setComposerValue('')
    },
    [config.model, config.modelProvider]
  )

  const handleNewThreadInCwd = useCallback(
    (cwd: string): void => {
      resetToDraft(cwd)
      void window.ccli
        .saveSettings({ lastCwd: cwd })
        .then(setSettings)
        .catch(() => undefined)
    },
    [resetToDraft]
  )

  const handleArchiveThread = useCallback(
    async (threadId: string): Promise<void> => {
      try {
        await window.ccli.rpc('thread/archive', { threadId })
        const archived = threads.find((thread) => thread.id === threadId)
        if (archived) {
          setArchivedThreads((previous) => [
            archived,
            ...previous.filter((thread) => thread.id !== threadId)
          ])
        }
        setThreads((previous) => previous.filter((thread) => thread.id !== threadId))
        if (currentThreadId === threadId) resetToDraft(config.cwd)
        void refreshThreads()
        addToast('会话已归档', 'warning')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [currentThreadId, config.cwd, refreshThreads, resetToDraft, addToast, threads]
  )

  const handleUnarchiveThread = useCallback(
    async (threadId: string): Promise<void> => {
      try {
        await window.ccli.rpc('thread/unarchive', { threadId })
        setArchivedThreads((previous) => previous.filter((thread) => thread.id !== threadId))
        await refreshThreads()
        addToast('会话已取消归档')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [addToast, refreshThreads]
  )

  const handleCompactThread = useCallback(
    async (threadId: string): Promise<void> => {
      try {
        await window.ccli.rpc('thread/compact/start', { threadId })
        addToast('已开始压缩上下文')
        if (currentThreadId === threadId) {
          await handleSelectThread(threadId, true)
        }
        void refreshThreads()
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [currentThreadId, handleSelectThread, refreshThreads, addToast]
  )

  const handleForkThread = useCallback(
    async (threadId: string): Promise<void> => {
      try {
        const response = await window.ccli.rpc<{ thread?: { id?: string } }>('thread/fork', {
          threadId,
          cwd: config.cwd,
          ...(config.model ? { model: config.model } : {}),
          ...(config.modelProvider ? { modelProvider: config.modelProvider } : {}),
          approvalPolicy: config.approval,
          sandbox: config.sandbox
        })
        const forkedId = response?.thread?.id
        if (typeof forkedId === 'string' && forkedId) {
          await refreshThreads()
          await handleSelectThread(forkedId)
          addToast('已从当前会话创建分支')
        } else {
          addToast('分支已创建，但未返回会话 ID', 'warning')
        }
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [config, refreshThreads, handleSelectThread, addToast]
  )

  const handleReviewThread = useCallback(
    async (threadId: string): Promise<void> => {
      try {
        const source =
          currentThreadId === threadId
            ? threadState
            : threads.find((thread) => thread.id === threadId)
        const sourceTitle = source ? getThreadTitle(source) : '当前会话'
        const started = await window.ccli.rpc<ThreadResumeResponse>('thread/start', {
          cwd: config.cwd,
          ...(config.model ? { model: config.model } : {}),
          ...(config.modelProvider ? { modelProvider: config.modelProvider } : {}),
          approvalPolicy: config.approval,
          sandbox: config.sandbox
        })
        const reviewThreadId = started.thread.id
        await window.ccli.rpc('review/start', {
          threadId: reviewThreadId,
          target: { type: 'uncommittedChanges' },
          delivery: 'inline'
        })
        await window.ccli
          .rpc('thread/name/set', {
            threadId: reviewThreadId,
            name: `审查：${sourceTitle}`.slice(0, 150)
          })
          .catch(() => undefined)
        await refreshThreads()
        await handleSelectThread(reviewThreadId, true)
        addToast('已创建审查会话')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [config, currentThreadId, threadState, threads, refreshThreads, handleSelectThread, addToast]
  )

  const handleRevertTurn = useCallback(
    async (turnId: string): Promise<void> => {
      if (!currentThreadId) return
      try {
        const threadId = currentThreadId
        await window.ccli.rpc('thread/revert', {
          threadId,
          beforeTurnId: turnId
        })
        await handleSelectThread(threadId, true)
        addToast('已回滚到所选轮次之前')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [currentThreadId, handleSelectThread, addToast]
  )

  const handleRenameThread = useCallback(
    async (threadId: string, name: string): Promise<void> => {
      const trimmed = name.trim()
      if (!trimmed) return
      try {
        await window.ccli.rpc('thread/name/set', { threadId, name: trimmed })
        await refreshThreads()
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [addToast, refreshThreads]
  )

  const handleDeleteThread = useCallback(
    async (threadId: string): Promise<void> => {
      const confirmed = window.confirm('确定删除这个会话？此操作不可恢复。')
      if (!confirmed) return
      try {
        await window.ccli.rpc('thread/delete', { threadId })
        setThreads((previous) => previous.filter((thread) => thread.id !== threadId))
        setArchivedThreads((previous) => previous.filter((thread) => thread.id !== threadId))
        if (currentThreadId === threadId) resetToDraft(config.cwd)
        void refreshThreads()
        addToast('会话已删除', 'warning')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [currentThreadId, config.cwd, refreshThreads, resetToDraft, addToast]
  )

  const handleArchiveProject = useCallback(
    async (cwd: string): Promise<void> => {
      const target = normalizeCwd(cwd)
      const projectThreads = threads.filter((thread) => normalizeCwd(thread.cwd) === target)
      if (projectThreads.length === 0) {
        addToast('该项目没有会话', 'warning')
        return
      }
      let failed = 0
      for (const thread of projectThreads) {
        try {
          await window.ccli.rpc('thread/archive', { threadId: thread.id })
        } catch {
          failed += 1
        }
      }
      setThreads((previous) => previous.filter((thread) => normalizeCwd(thread.cwd) !== target))
      if (failed === 0 && settings) {
        const nextProjects = settings.projects.filter((entry) => normalizeCwd(entry) !== target)
        const nextArchived = [
          ...(settings.archivedProjects ?? []).filter((entry) => normalizeCwd(entry) !== target),
          target
        ]
        if (nextProjects.length !== settings.projects.length) {
          const nextSettings = await window.ccli.saveSettings({
            projects: nextProjects,
            archivedProjects: nextArchived
          })
          setSettings(nextSettings)
        }
      }
      void refreshThreads()
      addToast(
        failed === 0 ? `已归档 ${projectThreads.length} 个会话` : `已归档部分会话（${failed} 个失败）`,
        failed === 0 ? 'warning' : 'error'
      )
    },
    [threads, refreshThreads, addToast, settings]
  )

  const handleRestoreProject = useCallback(
    async (cwd: string): Promise<void> => {
      if (!settings) return
      const target = normalizeCwd(cwd)
      const projects = settings.projects.some((entry) => normalizeCwd(entry) === target)
        ? settings.projects
        : [...settings.projects, cwd]
      const archivedProjects = (settings.archivedProjects ?? []).filter(
        (entry) => normalizeCwd(entry) !== target
      )
      try {
        const next = await window.ccli.saveSettings({ projects, archivedProjects })
        setSettings(next)
        addToast('项目已恢复')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [settings, addToast]
  )

  const handleRemoveArchivedProject = useCallback(
    async (cwd: string): Promise<void> => {
      if (!settings) return
      const target = normalizeCwd(cwd)
      const archivedProjects = (settings.archivedProjects ?? []).filter(
        (entry) => normalizeCwd(entry) !== target
      )
      try {
        const next = await window.ccli.saveSettings({ archivedProjects })
        setSettings(next)
        addToast('已移除归档项目记录')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [settings, addToast]
  )

  const handleSaveUpdateUrl = useCallback(
    async (url: string): Promise<void> => {
      try {
        const next = await window.ccli.saveSettings({ updateManifestUrl: url })
        setSettings(next)
        addToast('更新源已保存')
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [addToast]
  )

  const handleDeleteProject = useCallback(
    async (cwd: string): Promise<void> => {
      const target = normalizeCwd(cwd)
      const name = getBaseName(cwd) || cwd
      const confirmed = window.confirm(`删除项目「${name}」及其所有会话？\n不会删除磁盘上的文件。`)
      if (!confirmed) return
      const projectThreads = threads.filter((thread) => normalizeCwd(thread.cwd) === target)
      let failed = 0
      for (const thread of projectThreads) {
        try {
          await window.ccli.rpc('thread/delete', { threadId: thread.id })
        } catch {
          failed += 1
        }
      }
      setThreads((previous) => previous.filter((thread) => normalizeCwd(thread.cwd) !== target))
      const nextProjects = (settings?.projects ?? []).filter(
        (entry) => normalizeCwd(entry) !== target
      )
      try {
        const nextSettings = await window.ccli.saveSettings({ projects: nextProjects })
        setSettings(nextSettings)
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
      if (normalizeCwd(config.cwd) === target) {
        resetToDraft(nextProjects[0] || defaultCwd || config.cwd)
      }
      void refreshThreads()
      addToast(
        failed === 0 ? `已删除项目「${name}」` : `项目已删除，${failed} 个会话删除失败`,
        failed === 0 ? 'warning' : 'error'
      )
    },
    [threads, settings, config.cwd, defaultCwd, refreshThreads, resetToDraft, addToast]
  )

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

  const handleReconnect = useCallback(async (): Promise<BootstrapData | null> => {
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
      return data
    } catch (error) {
      addToast(errorMessage(error), 'error')
      return null
    } finally {
      setReconnecting(false)
    }
  }, [applyBootstrap, refreshThreads, addToast])

  const handleSaveModelConfig = useCallback(
    async (patch: ModelConfigPatch): Promise<void> => {
      try {
        const next = await window.ccli.saveSettings(patch)
        setSettings(next)
        setSettingsOpen(false)
        addToast('模型配置已保存，正在应用…', 'warning')
        const data = await handleReconnect()
        if (data) {
          const nextConfig = buildInitialConfig(data)
          setConfig(nextConfig)
          setThreadState(
            createEmptyThreadState(
              DRAFT_ID,
              nextConfig.cwd,
              nextConfig.model,
              nextConfig.modelProvider
            )
          )
        }
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [handleReconnect, addToast]
  )

  const handleProfileChange = useCallback(
    async (profileId: string): Promise<void> => {
      if (profileId === currentProfileId) return
      try {
        const nextSettings = await window.ccli.saveSettings({ profile: profileId })
        setSettings(nextSettings)
        setCurrentProfileId(profileId)
        setCurrentThreadId(null)
        threadIdRef.current = null
        pendingTurnIdRef.current = null
        setComposerValue('')
        addToast('已切换配置，正在重启本地连接…', 'warning')
        const data = await handleReconnect()
        if (data) {
          const nextConfig = buildInitialConfig(data)
          setConfig(nextConfig)
          setThreadState(
            createEmptyThreadState(
              DRAFT_ID,
              nextConfig.cwd,
              nextConfig.model,
              nextConfig.modelProvider
            )
          )
        }
      } catch (error) {
        addToast(errorMessage(error), 'error')
      }
    },
    [currentProfileId, handleReconnect, addToast]
  )

  const handleChooseExecutable = useCallback(async (): Promise<void> => {
    try {
      const executable = await window.ccli.chooseExecutable(settings?.codexBinary)
      if (!executable) return
      const next = await window.ccli.saveSettings({ codexBinary: executable })
      setSettings(next)
      addToast('已更新 ccli 可执行文件路径，正在重新连接…', 'warning')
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
      const command = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (command && key === 'n') {
        event.preventDefault()
        handleNewThread()
        return
      }
      if (command && key === 't') {
        event.preventDefault()
        handleNewThread()
        return
      }
      if (command && key === 'k') {
        event.preventDefault()
        setSearchOpen((open) => !open)
        return
      }
      if (command && key === ',') {
        event.preventDefault()
        setSettingsSection('model')
        setSettingsOpen(true)
        return
      }
      if (command && key === 'b') {
        event.preventDefault()
        setSidebarCollapsed((collapsed) => !collapsed)
        return
      }
      if (command && key === 'w' && workspaceOpen) {
        event.preventDefault()
        setWorkspaceOpen(false)
        return
      }
      if (event.key === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false)
        } else if (workspaceOpen) {
          setWorkspaceOpen(false)
        } else {
          setSearchOpen(false)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleNewThread, settingsOpen, workspaceOpen])

  const openSettings = useCallback((section: SettingsSection): void => {
    setSettingsSection(section)
    setSettingsOpen(true)
  }, [])

  const navigationDisabled = switching || submitting || stopping

  const activeRequest = pendingRequests[0] ?? null

  if (!booted) {
    return (
      <div className="app-loading" role="status">
        <span className="app-loading-spinner" aria-hidden="true" />
        <span>正在启动 ccli…</span>
      </div>
    )
  }

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <header className="title-bar">
        <div className="title-bar-left">
          {sidebarCollapsed ? (
            <button
              type="button"
              className="title-bar-button"
              onClick={() => {
                setSidebarCollapsed(false)
                setSearchOpen(true)
              }}
              aria-label="展开侧栏"
              title="展开侧栏"
            >
              <PanelLeftOpen size={17} />
            </button>
          ) : (
            <>
              <span className="title-bar-brand">ccli</span>
              <div className="title-bar-actions">
                <button
                  type="button"
                  className={`title-bar-button ${searchOpen ? 'is-active' : ''}`}
                  onClick={() => setSearchOpen((open) => !open)}
                  aria-label="搜索会话"
                  title="搜索会话"
                >
                  <Search size={16} />
                </button>
                <button
                  type="button"
                  className="title-bar-button"
                  onClick={() => setSidebarCollapsed(true)}
                  aria-label="收起侧栏"
                  title="收起侧栏"
                >
                  <PanelLeftClose size={17} />
                </button>
              </div>
            </>
          )}
        </div>
        <div className="title-bar-drag" />
        <div className="title-bar-actions">
          <button
            type="button"
            className={`title-bar-button ${workspaceOpen ? 'is-active' : ''}`}
            onClick={() => setWorkspaceOpen((open) => !open)}
            aria-label={workspaceOpen ? '收起右侧面板' : '新标签页'}
            title={workspaceOpen ? '收起右侧面板' : '新标签页'}
          >
            {workspaceOpen ? <PanelRightClose size={17} /> : <PanelRight size={17} />}
          </button>
        </div>
      </header>

      <div className="app-body">
      <Sidebar
        collapsed={sidebarCollapsed}
        threads={threads}
        sections={sections}
        currentThreadId={currentThreadId}
        currentCwd={config.cwd}
        status={status}
        loadingThreadId={loadingThreadId}
        navigationDisabled={navigationDisabled}
        onNewThread={handleNewThread}
        onOpenPlugins={() => openSettings('plugin-installed')}
        onSelectThread={(threadId) => void handleSelectThread(threadId)}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((open) => !open)}
        onChooseCwd={() => void handleChooseCwd()}
        onNewThreadInCwd={handleNewThreadInCwd}
        onArchiveThread={(threadId) => void handleArchiveThread(threadId)}
        onDeleteThread={(threadId) => void handleDeleteThread(threadId)}
        onRenameThread={(threadId, name) => void handleRenameThread(threadId, name)}
        onCreateSection={(name) => void handleCreateSection(name)}
        onRenameSection={(sectionId, name) => void handleRenameSection(sectionId, name)}
        onDeleteSection={(sectionId) => void handleDeleteSection(sectionId)}
        onMoveThreadToSection={(threadId, sectionId) =>
          void handleMoveThreadToSection(threadId, sectionId)
        }
        onCompactThread={(threadId) => void handleCompactThread(threadId)}
        onForkThread={(threadId) => void handleForkThread(threadId)}
        onReviewThread={(threadId) => void handleReviewThread(threadId)}
        archivedThreads={archivedThreads}
        archivedOpen={archivedOpen}
        onToggleArchived={() => setArchivedOpen((open) => !open)}
        onUnarchiveThread={(threadId) => void handleUnarchiveThread(threadId)}
        projects={settings?.projects ?? []}
        onArchiveProject={(cwd) => void handleArchiveProject(cwd)}
        onDeleteProject={(cwd) => void handleDeleteProject(cwd)}
        onOpenSettings={() => openSettings('model')}
      />
      <ChatView
        threadState={threadState}
        goal={threadGoal}
        config={config}
        models={models}
        providers={providers}
        providerCatalog={providerCatalog}
        status={status}
        composerValue={composerValue}
        attachments={attachments}
        skills={skills}
        selectedSkills={selectedSkills}
        mentionFiles={mentionFiles}
        selectedMentions={selectedMentions}
        textAttachments={textAttachments}
        reconnecting={reconnecting}
        switching={switching}
        submitting={submitting}
        stopping={stopping}
        onComposerChange={setComposerValue}
        onAddAttachments={addAttachments}
        onRemoveAttachment={removeAttachment}
        onAddSkill={addSkill}
        onRemoveSkill={removeSkill}
        onAddMention={addMention}
        onRemoveMention={removeMention}
        onAddTextAttachments={addTextAttachments}
        onRemoveTextAttachment={removeTextAttachment}
        onError={addToast}
        onSetGoal={(objective) => void handleSetGoal(objective)}
        onReview={() => {
          if (currentThreadId) void handleReviewThread(currentThreadId)
        }}
        onRevertTurn={(turnId) => void handleRevertTurn(turnId)}
        onSend={() =>
          void handleSend(
            composerValue,
            attachments,
            selectedSkills,
            selectedMentions,
            textAttachments
          )
        }
        onStop={() => void handleStop()}
        onReconnect={() => void handleReconnect()}
        onOpenSettings={() => openSettings('model')}
        onConfigChange={handleConfigChange}
        onProviderChange={handleProviderChange}
        projects={settings?.projects ?? []}
        onChooseCwd={() => void handleChooseCwd()}
        onSelectProject={handleNewThreadInCwd}
      />
      <WorkspacePanel
        open={workspaceOpen}
        cwd={config.cwd}
        onClose={() => setWorkspaceOpen(false)}
        onInsertPrompt={(text) => setComposerValue(text)}
      />
      </div>
      {settingsOpen && settings ? (
        <SettingsModal
          settings={settings}
          status={status}
          appVersion={appVersion}
          platform={platformLabel(platform)}
          busy={reconnecting}
          profiles={profiles}
          currentProfileId={currentProfileId}
          providers={providers}
          providerCatalog={providerCatalog}
          currentProviderId={config.modelProvider ?? ''}
          currentModel={config.model}
          currentEffort={config.effort}
          onClose={() => setSettingsOpen(false)}
          onChooseExecutable={() => void handleChooseExecutable()}
          onSaveBinary={handleSaveBinary}
          onReconnect={() => void handleReconnect()}
          onProfileChange={handleProfileChange}
          onSaveModelConfig={handleSaveModelConfig}
          onRestoreProject={(cwd) => void handleRestoreProject(cwd)}
          onRemoveArchivedProject={(cwd) => void handleRemoveArchivedProject(cwd)}
          onSaveUpdateUrl={handleSaveUpdateUrl}
          initialSection={settingsSection}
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
