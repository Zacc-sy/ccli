import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Blocks,
  Box,
  FolderOpen,
  Info,
  Layers,
  Loader2,
  Plug,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Store,
  Webhook,
  type LucideIcon
} from 'lucide-react'
import { PluginsView, type PluginTab } from './PluginsView'
import { getBaseName } from '../lib/format'
import type { JSX } from 'react'
import type {
  AppSettings,
  CodexModel,
  CodexProfileInfo,
  CodexStatus,
  ModelConfigPatch,
  ModelProviderSummary
} from '@shared/protocol'

export type SettingsSection =
  | 'model'
  | 'profile'
  | 'connection'
  | 'general'
  | 'data'
  | 'about'
  | 'plugin-installed'
  | 'plugin-marketplaces'
  | 'plugin-skills'
  | 'plugin-hooks'
  | 'plugin-mcp'

interface SettingsItem {
  id: SettingsSection
  label: string
  icon: LucideIcon
}

interface SettingsGroup {
  label: string
  items: SettingsItem[]
}

const NAV_GROUPS: SettingsGroup[] = [
  {
    label: '模型',
    items: [
      { id: 'model', label: '模型配置', icon: Box },
      { id: 'profile', label: '配置 Profile', icon: Layers }
    ]
  },
  {
    label: '插件',
    items: [
      { id: 'plugin-installed', label: '已安装插件', icon: Blocks },
      { id: 'plugin-marketplaces', label: '插件市场', icon: Store },
      { id: 'plugin-skills', label: '技能', icon: Sparkles },
      { id: 'plugin-hooks', label: 'Hooks', icon: Webhook },
      { id: 'plugin-mcp', label: 'MCP 服务器', icon: Plug }
    ]
  },
  {
    label: '应用',
    items: [
      { id: 'general', label: '常规', icon: Settings },
      { id: 'connection', label: '连接', icon: Plug }
    ]
  },
  {
    label: '数据与隐私',
    items: [{ id: 'data', label: '工作目录', icon: FolderOpen }]
  },
  {
    label: '关于',
    items: [{ id: 'about', label: '关于 ccli', icon: Info }]
  }
]

const SECTION_META: Record<SettingsSection, { title: string; subtitle: string }> = {
  model: { title: '模型配置', subtitle: '配置本地模型供应商、链接、模型与思考强度' },
  profile: { title: '配置 Profile', subtitle: '选择本地 Codex 配置文件，切换模型供应商与默认模型' },
  connection: { title: '连接', subtitle: '管理本地 Codex CLI 的连接方式' },
  general: { title: '常规', subtitle: '工作目录与启动行为' },
  data: { title: '工作目录', subtitle: '本地会话与项目数据' },
  about: { title: '关于 ccli', subtitle: '版本与运行环境' },
  'plugin-installed': { title: '已安装插件', subtitle: '管理当前已安装的 Codex 插件' },
  'plugin-marketplaces': { title: '插件市场', subtitle: '浏览、搜索并安装插件；管理市场源' },
  'plugin-skills': { title: '技能', subtitle: '查看与启用/禁用可用技能' },
  'plugin-hooks': { title: 'Hooks', subtitle: '查看插件与配置注册的 Hooks' },
  'plugin-mcp': { title: 'MCP 服务器', subtitle: '查看 MCP 服务器状态与工具清单' }
}

function pluginTabFromSection(section: SettingsSection): PluginTab {
  if (section === 'plugin-installed') return 'installed'
  if (section === 'plugin-marketplaces') return 'marketplaces'
  if (section === 'plugin-skills') return 'skills'
  if (section === 'plugin-hooks') return 'hooks'
  return 'mcp'
}

interface SettingsModalProps {
  settings: AppSettings
  status: CodexStatus
  appVersion: string
  platform: string
  busy: boolean
  profiles: CodexProfileInfo[]
  currentProfileId: string
  providers: ModelProviderSummary[]
  providerCatalog: Record<string, CodexModel[]>
  currentProviderId: string
  currentModel: string | null
  currentEffort: string
  onClose: () => void
  onChooseExecutable: () => void
  onSaveBinary: (path: string) => Promise<void>
  onReconnect: () => void
  onProfileChange: (profileId: string) => void
  onSaveModelConfig: (patch: ModelConfigPatch) => Promise<void>
  onRestoreProject: (cwd: string) => void
  onRemoveArchivedProject: (cwd: string) => void
  onSaveUpdateUrl: (url: string) => Promise<void>
  initialSection?: SettingsSection
}

function statusLabel(status: CodexStatus): { label: string; detail: string; tone: string } {
  switch (status.state) {
    case 'connected':
      return {
        label: 'ccli 已连接',
        detail: status.version ? `版本 ${status.version}` : '本地 app-server 运行中',
        tone: 'success'
      }
    case 'starting':
      return { label: '正在连接…', detail: '正在初始化本地 app-server', tone: 'starting' }
    case 'disconnected':
      return { label: '尚未连接', detail: status.error || '请检查可执行文件路径', tone: 'error' }
    case 'error':
    default:
      return { label: '连接异常', detail: status.error || '无法连接到本地 ccli', tone: 'error' }
  }
}

function SettingsRow({
  label,
  description,
  children
}: {
  label: string
  description?: string
  children: JSX.Element
}): JSX.Element {
  return (
    <div className="settings-row">
      <div className="settings-row-copy">
        <span className="settings-row-label">{label}</span>
        {description ? <span className="settings-row-description">{description}</span> : null}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  )
}

export function SettingsModal({
  settings,
  status,
  appVersion,
  platform,
  busy,
  profiles,
  currentProfileId,
  providers,
  providerCatalog,
  currentProviderId,
  currentModel,
  currentEffort,
  onClose,
  onChooseExecutable,
  onSaveBinary,
  onReconnect,
  onProfileChange,
  onSaveModelConfig,
  onRestoreProject,
  onRemoveArchivedProject,
  onSaveUpdateUrl,
  initialSection = 'model'
}: SettingsModalProps): JSX.Element {
  const [section, setSection] = useState<SettingsSection>(initialSection)
  const [updateUrl, setUpdateUrl] = useState(settings.updateManifestUrl || '')
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const [updateProgress, setUpdateProgress] = useState(0)

  useEffect(() => {
    return window.ccli.onUpdateProgress((progress) => {
      setUpdateMessage(progress.message)
      setUpdateProgress(progress.percent)
    })
  }, [])

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])
  const [query, setQuery] = useState('')
  const [binaryPath, setBinaryPath] = useState(settings.codexBinary)
  const [providerId, setProviderId] = useState('')
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [modelList, setModelList] = useState<string[]>([])
  const [newModel, setNewModel] = useState('')

  const connection = statusLabel(status)
  const currentProfile = profiles.find((profile) => profile.id === currentProfileId) ?? null

  useEffect(() => {
    setBinaryPath(settings.codexBinary)
  }, [settings.codexBinary])

  useEffect(() => {
    const initialProvider =
      settings.providerId && providers.some((entry) => entry.id === settings.providerId)
        ? settings.providerId
        : currentProviderId && providers.some((entry) => entry.id === currentProviderId)
          ? currentProviderId
          : (providers.find((entry) => entry.id === 'openai')?.id ?? providers[0]?.id ?? 'openai')
    const configured = settings.modelOptions[initialProvider] ?? []
    const catalogModels = (providerCatalog[initialProvider] ?? []).map((entry) => entry.model)
    const list = configured.length > 0 ? configured : catalogModels
    setProviderId(initialProvider)
    setModelList(list)
    setModel(settings.model || currentModel || list[0] || '')
    setEffort(settings.effort || currentEffort || '')
    setBaseUrl(
      settings.providerBaseUrl[initialProvider] ??
        providers.find((entry) => entry.id === initialProvider)?.baseUrl ??
        ''
    )
  }, [settings, providers, providerCatalog, currentProviderId, currentModel, currentEffort])

  const filteredGroups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return NAV_GROUPS
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.label.toLowerCase().includes(needle))
    })).filter((group) => group.items.length > 0)
  }, [query])

  const handleProviderSelect = (nextProviderId: string): void => {
    setProviderId(nextProviderId)
    const configured = settings.modelOptions[nextProviderId] ?? []
    const catalogModels = (providerCatalog[nextProviderId] ?? []).map((entry) => entry.model)
    const list = configured.length > 0 ? configured : catalogModels
    setModelList(list)
    setModel(settings.providerId === nextProviderId && settings.model ? settings.model : list[0] ?? '')
    setBaseUrl(
      settings.providerBaseUrl[nextProviderId] ??
        providers.find((entry) => entry.id === nextProviderId)?.baseUrl ??
        ''
    )
  }

  const addModel = (): void => {
    const value = newModel.trim()
    if (!value || modelList.includes(value)) {
      setNewModel('')
      return
    }
    const next = [...modelList, value]
    setModelList(next)
    setModel(value)
    setNewModel('')
  }

  const removeModel = (value: string): void => {
    const next = modelList.filter((entry) => entry !== value)
    setModelList(next)
    if (model === value) setModel(next[0] ?? '')
  }

  const selectedCatalogModel = (providerCatalog[providerId] ?? []).find(
    (entry) => entry.model === model
  )
  const effortOptions = selectedCatalogModel?.supportedReasoningEfforts.length
    ? selectedCatalogModel.supportedReasoningEfforts.map((entry) => entry.reasoningEffort)
    : ['low', 'medium', 'high', 'max']

  const saveModelConfig = async (): Promise<void> => {
    await onSaveModelConfig({
      providerId,
      model,
      effort,
      modelOptions: { ...settings.modelOptions, [providerId]: modelList },
      providerBaseUrl: baseUrl.trim()
        ? { ...settings.providerBaseUrl, [providerId]: baseUrl.trim() }
        : settings.providerBaseUrl
    })
  }

  const renderModelSection = (): JSX.Element => (
    <>
      <div className="settings-section-title">详细信息</div>
      <SettingsRow label="供应商" description="选择本次会话使用的模型供应商">
        <select
          className="settings-control"
          aria-label="供应商"
          value={providerId}
          disabled={busy || providers.length === 0}
          onChange={(event) => handleProviderSelect(event.target.value)}
        >
          {providers.length === 0 ? <option value="openai">OpenAI</option> : null}
          {providers.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.name}</option>
          ))}
        </select>
      </SettingsRow>

      <SettingsRow label="链接" description="自定义供应商的 API 地址">
        <input
          className="settings-control"
          aria-label="供应商链接"
          value={baseUrl}
          disabled={busy || providerId === 'openai'}
          placeholder={providerId === 'openai' ? '由 Codex 内置' : 'https://...'}
          spellCheck={false}
          onChange={(event) => setBaseUrl(event.target.value)}
        />
      </SettingsRow>

      <SettingsRow label="模型" description="从已配置的模型中选择">
        <select
          className="settings-control"
          aria-label="默认模型"
          value={model}
          disabled={busy || modelList.length === 0}
          onChange={(event) => setModel(event.target.value)}
        >
          {modelList.length === 0 ? <option value="">未配置模型</option> : null}
          {modelList.map((entry) => (
            <option key={entry} value={entry}>{entry}</option>
          ))}
        </select>
      </SettingsRow>

      <SettingsRow label="思考强度" description="推理强度档位">
        <select
          className="settings-control"
          aria-label="默认思考强度"
          value={effort}
          disabled={busy || effortOptions.length === 0}
          onChange={(event) => setEffort(event.target.value)}
        >
          {effortOptions.length === 0 ? <option value="">默认</option> : null}
          {effortOptions.map((entry) => (
            <option key={entry} value={entry}>{entry}</option>
          ))}
        </select>
      </SettingsRow>

      <div className="settings-inline-block">
        <div className="settings-inline-label">可用模型</div>
        <div className="settings-model-list">
          {modelList.map((entry) => (
            <span className="settings-model-chip" key={entry}>
              <span>{entry}</span>
              <button
                type="button"
                className="settings-model-remove"
                aria-label={`移除模型 ${entry}`}
                onClick={() => removeModel(entry)}
              >
                ×
              </button>
            </span>
          ))}
          {modelList.length === 0 ? <span className="settings-model-empty">还没有可用模型</span> : null}
        </div>
        <div className="settings-inline-add">
          <input
            className="settings-control"
            aria-label="添加模型"
            value={newModel}
            placeholder="输入模型名，添加到可选列表"
            spellCheck={false}
            onChange={(event) => setNewModel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                addModel()
              }
            }}
          />
          <button type="button" className="button subtle" onClick={addModel} disabled={!newModel.trim()}>
            添加模型
          </button>
        </div>
      </div>

      <div className="settings-actions">
        <button type="button" className="button primary" onClick={() => void saveModelConfig()} disabled={busy}>
          保存模型配置
        </button>
      </div>
    </>
  )

  const renderProfileSection = (): JSX.Element => (
    <>
      <div className="settings-section-title">详细信息</div>
      <SettingsRow label="配置 Profile" description="切换本地 Codex 配置文件，会重启本地连接">
        <select
          className="settings-control"
          aria-label="配置 Profile"
          value={currentProfileId}
          disabled={busy || profiles.length <= 1}
          onChange={(event) => onProfileChange(event.target.value)}
        >
          {profiles.length === 0 ? <option value="default">默认配置</option> : null}
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>{profile.name}</option>
          ))}
        </select>
      </SettingsRow>
      <SettingsRow label="当前模型" description="该 Profile 中配置的默认模型">
        <code className="settings-value-code">
          {currentProfile?.model || '未指定'}
          {currentProfile?.modelProvider ? ` @ ${currentProfile.modelProvider}` : ''}
        </code>
      </SettingsRow>
      <SettingsRow label="配置文件" description="Profile 对应的本地文件">
        <code className="settings-value-code">{currentProfile?.filePath || '未找到'}</code>
      </SettingsRow>
    </>
  )

  const renderConnectionSection = (): JSX.Element => (
    <>
      <div className="settings-section-title">详细信息</div>
      <SettingsRow label="连接状态" description="本地 app-server 的运行状态">
        <div className={`settings-status status-${connection.tone}`}>
          <span className="connection-dot" aria-hidden="true" />
          <span>{connection.label}</span>
          <span className="settings-status-detail">{connection.detail}</span>
          <button
            type="button"
            className="button subtle small"
            onClick={onReconnect}
            disabled={busy || status.state === 'starting'}
          >
            {busy ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
            重新连接
          </button>
        </div>
      </SettingsRow>
      <SettingsRow label="可执行文件" description="codex app-server 的启动文件">
        <div className="settings-inline-add">
          <input
            className="settings-control"
            aria-label="ccli 可执行文件路径"
            value={binaryPath}
            placeholder="留空则自动检测"
            spellCheck={false}
            onChange={(event) => setBinaryPath(event.target.value)}
          />
          <button type="button" className="button subtle" onClick={onChooseExecutable}>
            选择文件
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void onSaveBinary(binaryPath)}
            disabled={busy}
          >
            保存并重连
          </button>
        </div>
      </SettingsRow>
    </>
  )

  const renderGeneralSection = (): JSX.Element => (
    <>
      <div className="settings-section-title">详细信息</div>
      <SettingsRow label="工作目录" description="新会话默认使用的本地目录">
        <code className="settings-value-code">{settings.lastCwd || '未设置'}</code>
      </SettingsRow>
      <SettingsRow label="配置 Profile" description="当前使用的本地配置文件">
        <code className="settings-value-code">{currentProfile?.name || '默认配置'}</code>
      </SettingsRow>
    </>
  )

  const renderDataSection = (): JSX.Element => (
    <>
      <div className="settings-section-title">详细信息</div>
      <SettingsRow label="工作目录" description="会话与项目文件所在的本地目录">
        <code className="settings-value-code">{settings.lastCwd || '未设置'}</code>
      </SettingsRow>
      <SettingsRow label="已归档项目" description="归档项目会话后可在此恢复项目入口">
        <div className="settings-archived-projects">
          {(settings.archivedProjects ?? []).length === 0 ? (
            <span className="settings-value-muted">无</span>
          ) : (
            (settings.archivedProjects ?? []).map((cwd) => (
              <div className="settings-archived-project" key={cwd}>
                <span title={cwd}>{getBaseName(cwd) || cwd}</span>
                <button type="button" className="button subtle small" onClick={() => onRestoreProject(cwd)}>
                  恢复
                </button>
                <button
                  type="button"
                  className="button danger small"
                  onClick={() => onRemoveArchivedProject(cwd)}
                >
                  移除
                </button>
              </div>
            ))
          )}
        </div>
      </SettingsRow>
      <SettingsRow label="会话存储" description="会话由本地 Codex app-server 保存在本机">
        <span className="settings-value-muted">本地存储</span>
      </SettingsRow>
      <SettingsRow label="项目信任" description="由 Codex 配置文件中的 projects 管理">
        <span className="settings-value-muted">由 Codex 配置管理</span>
      </SettingsRow>
    </>
  )

  const runUpdate = async (): Promise<void> => {
    if (updateBusy) return
    setUpdateBusy(true)
    setUpdateProgress(0)
    setUpdateMessage('正在检查更新…')
    try {
      const result = await window.ccli.checkUpdate()
      if (!result.hasUpdate) {
        setUpdateMessage('无更新')
        window.alert('无更新')
        return
      }
      if (!result.url) {
        setUpdateMessage('更新包地址缺失')
        window.alert('更新包地址缺失，请在更新源中填写 url')
        return
      }
      setUpdateMessage(`发现新版本 ${result.latestVersion}，正在下载…`)
      await window.ccli.installUpdate(result.url)
      setUpdateMessage('更新完成，正在重启…')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setUpdateMessage(message)
      window.alert(message)
    } finally {
      setUpdateBusy(false)
    }
  }

  const renderAboutSection = (): JSX.Element => (
    <>
      <div className="settings-section-title">详细信息</div>
      <SettingsRow label="应用" description="ccli 桌面工作台">
        <span className="settings-value-muted">ccli {appVersion || '0.1.0'}</span>
      </SettingsRow>
      <SettingsRow label="平台" description="当前操作系统">
        <span className="settings-value-muted">{platform}</span>
      </SettingsRow>
      <SettingsRow label="Codex CLI" description="本地 app-server 版本">
        <span className="settings-value-muted">{status.version || '未连接'}</span>
      </SettingsRow>
      <SettingsRow label="DeepSeek Harness" description="检测到本机 DSH 时，可把当前项目交给 DSH 打开">
        <button
          type="button"
          className="button subtle small"
          onClick={() => {
            void window.ccli
              .openDsh(settings.lastCwd)
              .then((opened) => {
                if (!opened) window.alert('未检测到 /Applications/DeepSeek Harness.app')
              })
              .catch(() => window.alert('无法打开 DeepSeek Harness'))
          }}
        >
          在 DSH 中打开
        </button>
      </SettingsRow>
      <SettingsRow label="更新源" description="填写 update.json 的 URL；留空则无法检查更新">
        <div className="settings-update-panel">
        <div className="settings-inline-add">
          <input
            className="settings-control"
            aria-label="更新源 URL"
            value={updateUrl}
            placeholder="https://example.com/update.json"
            spellCheck={false}
            onChange={(event) => setUpdateUrl(event.target.value)}
          />
          <button
            type="button"
            className="button subtle"
            onClick={() => void onSaveUpdateUrl(updateUrl)}
          >
            保存
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void runUpdate()}
            disabled={updateBusy}
          >
            {updateBusy ? '正在更新…' : '检查更新'}
          </button>
        </div>
        {updateBusy ? (
          <div className="update-progress" role="progressbar" aria-valuenow={updateProgress} aria-valuemin={0} aria-valuemax={100}>
            <div className="update-progress-bar" style={{ width: `${updateProgress}%` }} />
          </div>
        ) : null}
        {updateMessage ? <div className="update-status">{updateMessage}</div> : null}
        </div>
      </SettingsRow>
    </>
  )

  const renderContent = (): JSX.Element => {
    if (section.startsWith('plugin-')) {
      return (
        <PluginsView
          embedded
          tab={pluginTabFromSection(section)}
          cwd={settings.lastCwd}
        />
      )
    }
    const meta = SECTION_META[section]
    return (
      <div className="settings-page">
        <h1 className="settings-page-title">{meta.title}</h1>
        <p className="settings-page-subtitle">{meta.subtitle}</p>
        {section === 'model' ? renderModelSection() : null}
        {section === 'profile' ? renderProfileSection() : null}
        {section === 'connection' ? renderConnectionSection() : null}
        {section === 'general' ? renderGeneralSection() : null}
        {section === 'data' ? renderDataSection() : null}
        {section === 'about' ? renderAboutSection() : null}
      </div>
    )
  }

  return (
    <div className="settings-view" role="dialog" aria-modal="true" aria-label="设置">
      <aside className="settings-sidebar">
        <button type="button" className="settings-back" onClick={onClose}>
          <ArrowLeft size={16} />
          <span>返回</span>
        </button>

        <div className="settings-search">
          <Search size={14} className="settings-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索"
            aria-label="搜索设置"
          />
        </div>

        <nav className="settings-nav" aria-label="设置分类">
          {filteredGroups.map((group) => (
            <div className="settings-nav-group" key={group.label}>
              <div className="settings-nav-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`settings-nav-item ${section === item.id ? 'is-active' : ''}`}
                    onClick={() => setSection(item.id)}
                  >
                    <Icon size={15} />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main className="settings-main">{renderContent()}</main>
    </div>
  )
}
