import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Blocks,
  CheckCircle2,
  Loader2,
  Plug,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Webhook,
  X
} from 'lucide-react'
import type { JSX } from 'react'
import type {
  HooksListEntry,
  HooksListResponse,
  MarketplaceAddResponse,
  McpServerConfig,
  McpServerStatus,
  McpServerStatusListResponse,
  PluginCatalogEntry,
  PluginDetail,
  PluginInstallResponse,
  PluginListResponse,
  PluginReadResponse,
  PluginSummary,
  SkillsListEntry,
  SkillsListResponse
} from '@shared/protocol'
import { errorMessage } from '../lib/format'

export type PluginTab = 'installed' | 'marketplaces' | 'skills' | 'hooks' | 'mcp'

interface PluginsViewProps {
  cwd: string
  onClose?: () => void
  embedded?: boolean
  tab?: PluginTab
}

interface InstalledPlugin {
  plugin: PluginSummary
  marketplaceName: string
  marketplacePath: string | null
}

const NAV_ITEMS: Array<{ id: PluginTab; label: string; icon: typeof Blocks }> = [
  { id: 'installed', label: '已安装', icon: Blocks },
  { id: 'marketplaces', label: '插件市场', icon: Store },
  { id: 'skills', label: '技能', icon: Sparkles },
  { id: 'hooks', label: 'Hooks', icon: Webhook },
  { id: 'mcp', label: 'MCP 服务器', icon: Plug }
]

const TAB_META: Record<PluginTab, { title: string; subtitle: string }> = {
  installed: { title: '已安装插件', subtitle: '管理当前已安装的 Codex 插件' },
  marketplaces: { title: '插件市场', subtitle: '浏览、搜索并安装插件；管理市场源' },
  skills: { title: '技能', subtitle: '查看与启用/禁用可用技能' },
  hooks: { title: 'Hooks', subtitle: '查看插件与配置注册的 Hooks' },
  mcp: { title: 'MCP 服务器', subtitle: '查看 MCP 服务器状态与工具清单' }
}

function pluginVersion(plugin: PluginSummary): string {
  return plugin.localVersion || plugin.version || ''
}

const MARKETPLACE_RANK: Record<string, number> = {
  'openai-bundled': 0,
  'openai-primary-runtime': 1,
  'openai-curated-remote': 2
}

function marketplaceRank(name: string): number {
  return MARKETPLACE_RANK[name] ?? 3
}

function catalogToSummary(entry: PluginCatalogEntry): PluginSummary {
  const source: Record<string, unknown> =
    entry.sourceType === 'local'
      ? { type: 'local', path: entry.sourcePath }
      : entry.sourceType === 'remote'
        ? { type: 'remote', id: entry.pluginId }
        : { type: entry.sourceType }
  return {
    id: entry.pluginId,
    remotePluginId: entry.pluginId,
    version: entry.version,
    localVersion: entry.installed ? entry.version : null,
    name: entry.name,
    shareContext: null,
    source,
    installed: entry.installed,
    installedAt: null,
    enabled: entry.enabled,
    installPolicy: entry.installPolicy as PluginSummary['installPolicy'],
    installPolicySource: null,
    mustShowInstallationInterstitial: null,
    authPolicy: entry.authPolicy as PluginSummary['authPolicy'],
    availability: 'AVAILABLE'
  }
}

function catalogEntryToInstalled(entry: PluginCatalogEntry): InstalledPlugin {
  return {
    plugin: catalogToSummary(entry),
    marketplaceName: entry.marketplaceName,
    marketplacePath: entry.marketplacePath
  }
}

function countTools(server: McpServerStatus): number {
  return server.tools && typeof server.tools === 'object' ? Object.keys(server.tools).length : 0
}

export function PluginsView({
  cwd,
  onClose,
  embedded = false,
  tab: controlledTab
}: PluginsViewProps): JSX.Element {
  const [internalTab, setInternalTab] = useState<PluginTab>('installed')
  const tab = embedded && controlledTab ? controlledTab : internalTab
  const [loading, setLoading] = useState(true)
  const [pluginsLoading, setPluginsLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pluginList, setPluginList] = useState<PluginListResponse | null>(null)
  const [installedList, setInstalledList] = useState<PluginListResponse | null>(null)
  const [catalog, setCatalog] = useState<PluginCatalogEntry[]>([])
  const [catalogInstalled, setCatalogInstalled] = useState<PluginCatalogEntry[]>([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [marketplaceFilter, setMarketplaceFilter] = useState('all')
  const [visibleCount, setVisibleCount] = useState(80)
  const [skills, setSkills] = useState<SkillsListEntry[]>([])
  const [hooks, setHooks] = useState<HooksListEntry[]>([])
  const [mcpServers, setMcpServers] = useState<McpServerStatus[]>([])
  const [mcpConfigs, setMcpConfigs] = useState<McpServerConfig[]>([])
  const [mcpFormOpen, setMcpFormOpen] = useState(false)
  const [mcpName, setMcpName] = useState('')
  const [mcpUrl, setMcpUrl] = useState('')
  const [mcpCommand, setMcpCommand] = useState('')
  const [mcpArgs, setMcpArgs] = useState('')
  const [mcpEnv, setMcpEnv] = useState('')
  const [mcpBusy, setMcpBusy] = useState(false)
  const [detail, setDetail] = useState<PluginDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [marketplaceSource, setMarketplaceSource] = useState('')
  const [marketplaceRef, setMarketplaceRef] = useState('')

  const loadAll = useCallback(async (forceCatalog = false): Promise<void> => {
    setLoading(true)
    setPluginsLoading(true)
    setError('')
    const cwds = cwd ? [cwd] : undefined
    const fastResults = await Promise.allSettled([
      window.ccli.rpc<SkillsListResponse>('skills/list', { cwds }),
      window.ccli.rpc<HooksListResponse>('hooks/list', { cwds }),
      window.ccli.rpc<McpServerStatusListResponse>('mcpServerStatus/list', {
        detail: 'toolsAndAuthOnly',
        limit: 100
      }),
      window.ccli.listMcpServers()
    ])
    const [skillsResult, hooksResult, mcpResult, mcpConfigResult] = fastResults
    if (skillsResult.status === 'fulfilled') {
      setSkills(Array.isArray(skillsResult.value?.data) ? skillsResult.value.data : [])
    }
    if (hooksResult.status === 'fulfilled') {
      setHooks(Array.isArray(hooksResult.value?.data) ? hooksResult.value.data : [])
    }
    if (mcpResult.status === 'fulfilled') {
      setMcpServers(Array.isArray(mcpResult.value?.data) ? mcpResult.value.data : [])
    }
    if (mcpConfigResult.status === 'fulfilled') {
      setMcpConfigs(Array.isArray(mcpConfigResult.value?.servers) ? mcpConfigResult.value.servers : [])
    }
    const fastFailed = fastResults.find((entry) => entry.status === 'rejected')
    if (fastFailed && fastFailed.status === 'rejected') {
      setError(errorMessage(fastFailed.reason, '部分插件数据加载失败'))
    }
    setLoading(false)

    setCatalogLoading(true)
    try {
      const [list, installed, catalogResult] = await Promise.all([
        window.ccli.rpc<PluginListResponse>('plugin/list', {
          cwds,
          marketplaceKinds: ['local']
        }),
        window.ccli.rpc<PluginListResponse>('plugin/installed', { cwds }),
        window.ccli.listPluginCatalog(forceCatalog)
      ])
      setPluginList(list)
      setInstalledList(installed)
      setCatalogInstalled(Array.isArray(catalogResult?.installed) ? catalogResult.installed : [])
      setCatalog(Array.isArray(catalogResult?.available) ? catalogResult.available : [])
      setCatalogError(typeof catalogResult?.error === 'string' ? catalogResult.error : '')
    } catch (err) {
      setError(errorMessage(err, '插件列表加载失败'))
    } finally {
      setPluginsLoading(false)
      setCatalogLoading(false)
    }
  }, [cwd])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const installedPlugins = useMemo<InstalledPlugin[]>(() => {
    if (catalogInstalled.length > 0) {
      return catalogInstalled
        .map(catalogEntryToInstalled)
        .sort((a, b) => a.plugin.name.localeCompare(b.plugin.name))
    }
    const result: InstalledPlugin[] = []
    const seen = new Set<string>()
    for (const source of [installedList, pluginList]) {
      if (!source) continue
      for (const marketplace of source.marketplaces) {
        for (const plugin of marketplace.plugins) {
          if (!plugin.installed) continue
          const key = plugin.id || `${marketplace.name}:${plugin.name}`
          if (seen.has(key)) continue
          seen.add(key)
          result.push({
            plugin,
            marketplaceName: marketplace.name,
            marketplacePath: marketplace.path
          })
        }
      }
    }
    return result
  }, [catalogInstalled, installedList, pluginList])

  const allPlugins = useMemo<InstalledPlugin[]>(() => {
    if (catalog.length > 0 || catalogInstalled.length > 0) {
      const seen = new Set<string>()
      const result: InstalledPlugin[] = []
      const push = (entry: PluginCatalogEntry): void => {
        if (seen.has(entry.pluginId)) {
          return
        }
        seen.add(entry.pluginId)
        result.push(catalogEntryToInstalled(entry))
      }
      for (const entry of catalogInstalled) {
        push(entry)
      }
      for (const entry of catalog) {
        if (!entry.installed && entry.installPolicy === 'NOT_AVAILABLE') {
          continue
        }
        push(entry)
      }
      return result.sort((a, b) => {
        const rankDiff = marketplaceRank(a.marketplaceName) - marketplaceRank(b.marketplaceName)
        if (rankDiff !== 0) {
          return rankDiff
        }
        const appA = a.plugin.name.startsWith('app-') ? 1 : 0
        const appB = b.plugin.name.startsWith('app-') ? 1 : 0
        if (appA !== appB) {
          return appA - appB
        }
        return a.plugin.name.localeCompare(b.plugin.name)
      })
    }
    if (!pluginList) return []
    const result: InstalledPlugin[] = []
    for (const marketplace of pluginList.marketplaces) {
      for (const plugin of marketplace.plugins) {
        result.push({
          plugin,
          marketplaceName: marketplace.name,
          marketplacePath: marketplace.path
        })
      }
    }
    return result
  }, [catalog, catalogInstalled, pluginList])

  const filteredPlugins = useMemo<InstalledPlugin[]>(() => {
    const term = searchTerm.trim().toLowerCase()
    return allPlugins.filter((entry) => {
      if (
        marketplaceFilter === 'official' &&
        entry.marketplaceName !== 'openai-bundled' &&
        entry.marketplaceName !== 'openai-primary-runtime'
      ) {
        return false
      }
      if (
        marketplaceFilter !== 'all' &&
        marketplaceFilter !== 'official' &&
        entry.marketplaceName !== marketplaceFilter
      ) {
        return false
      }
      if (!term) {
        return true
      }
      return (
        entry.plugin.name.toLowerCase().includes(term) ||
        entry.marketplaceName.toLowerCase().includes(term) ||
        (entry.plugin.id || '').toLowerCase().includes(term)
      )
    })
  }, [allPlugins, marketplaceFilter, searchTerm])

  const marketplaces = useMemo<Array<{ name: string; count: number }>>(() => {
    const counts = new Map<string, number>()
    for (const entry of allPlugins) {
      counts.set(entry.marketplaceName, (counts.get(entry.marketplaceName) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => marketplaceRank(a.name) - marketplaceRank(b.name) || a.name.localeCompare(b.name))
  }, [allPlugins])

  useEffect(() => {
    setVisibleCount(80)
  }, [searchTerm, marketplaceFilter])

  const refreshWithNotice = async (message: string, forceCatalog = false): Promise<void> => {
    setNotice(message)
    await loadAll(forceCatalog)
  }

  const installPlugin = async (entry: { plugin: PluginSummary; marketplaceName: string; marketplacePath: string | null }): Promise<void> => {
    const id = entry.plugin.id || entry.plugin.name
    setBusyId(id)
    try {
      const response = await window.ccli.rpc<PluginInstallResponse>('plugin/install', {
        pluginName: entry.plugin.name,
        marketplacePath: entry.marketplacePath,
        remoteMarketplaceName: entry.marketplacePath ? null : entry.marketplaceName
      })
      await window.ccli.rpc('plugin/reconcile', { reason: 'ccli-dsh install' }).catch(() => undefined)
      const needingAuth = Array.isArray(response?.appsNeedingAuth) ? response.appsNeedingAuth : []
      if (needingAuth.length > 0) {
        const names = needingAuth.map((app) => app.name).filter(Boolean).join('、')
        for (const app of needingAuth) {
          if (typeof app.installUrl === 'string' && /^https?:\/\//i.test(app.installUrl)) {
            void window.ccli.openExternal(app.installUrl).catch(() => undefined)
          }
        }
        await refreshWithNotice(`插件「${entry.plugin.name}」已安装，但需要授权：${names}`, true)
      } else {
        await refreshWithNotice(`已安装插件「${entry.plugin.name}」`, true)
      }
    } catch (err) {
      setError(errorMessage(err, '插件安装失败'))
    } finally {
      setBusyId(null)
    }
  }

  const uninstallPlugin = async (entry: { plugin: PluginSummary; marketplaceName: string; marketplacePath: string | null }): Promise<void> => {
    const confirmed = window.confirm(`确定卸载插件「${entry.plugin.name}」？`)
    if (!confirmed) return
    const id = entry.plugin.id || entry.plugin.name
    setBusyId(id)
    try {
      await window.ccli.rpc('plugin/uninstall', { pluginId: entry.plugin.id })
      await window.ccli.rpc('plugin/reconcile', { reason: 'ccli-dsh uninstall' }).catch(() => undefined)
      await refreshWithNotice(`已卸载插件「${entry.plugin.name}」`, true)
    } catch (err) {
      setError(errorMessage(err, '插件卸载失败'))
    } finally {
      setBusyId(null)
    }
  }

  const openDetail = async (entry: { plugin: PluginSummary; marketplaceName: string; marketplacePath: string | null }): Promise<void> => {
    setDetailLoading(true)
    setDetail(null)
    try {
      const response = await window.ccli.rpc<PluginReadResponse>('plugin/read', {
        pluginName: entry.plugin.name,
        marketplacePath: entry.marketplacePath,
        remoteMarketplaceName: entry.marketplacePath ? null : entry.marketplaceName
      })
      setDetail(response?.plugin ?? null)
    } catch (err) {
      setError(errorMessage(err, '插件详情加载失败'))
    } finally {
      setDetailLoading(false)
    }
  }

  const addMarketplace = async (): Promise<void> => {
    const source = marketplaceSource.trim()
    if (!source) return
    setBusyId('marketplace:add')
    try {
      const response = await window.ccli.rpc<MarketplaceAddResponse>(
        'marketplace/add',
        { source, refName: marketplaceRef.trim() || undefined }
      )
      setMarketplaceSource('')
      setMarketplaceRef('')
      await refreshWithNotice(
        response?.alreadyAdded ? '市场已存在' : `已添加市场「${response?.marketplaceName ?? source}」`
      )
    } catch (err) {
      setError(errorMessage(err, '市场添加失败'))
    } finally {
      setBusyId(null)
    }
  }

  const removeMarketplace = async (name: string): Promise<void> => {
    const confirmed = window.confirm(`确定移除市场「${name}」？已安装的插件不会被自动删除。`)
    if (!confirmed) return
    setBusyId(`marketplace:remove:${name}`)
    try {
      await window.ccli.rpc('marketplace/remove', { marketplaceName: name })
      await refreshWithNotice(`已移除市场「${name}」`)
    } catch (err) {
      setError(errorMessage(err, '市场移除失败'))
    } finally {
      setBusyId(null)
    }
  }

  const upgradeMarketplaces = async (name?: string): Promise<void> => {
    setBusyId(name ? `marketplace:upgrade:${name}` : 'marketplace:upgrade:all')
    try {
      await window.ccli.rpc('marketplace/upgrade', name ? { marketplaceName: name } : {})
      await refreshWithNotice('市场已升级')
    } catch (err) {
      setError(errorMessage(err, '市场升级失败'))
    } finally {
      setBusyId(null)
    }
  }

  const toggleSkill = async (skill: { name: string; path: string; enabled: boolean }): Promise<void> => {
    setBusyId(`skill:${skill.path || skill.name}`)
    try {
      await window.ccli.rpc('skills/config/write', {
        path: skill.path || undefined,
        name: skill.path ? undefined : skill.name,
        enabled: !skill.enabled
      })
      const cwds = cwd ? [cwd] : undefined
      const response = await window.ccli.rpc<SkillsListResponse>('skills/list', { cwds })
      setSkills(Array.isArray(response?.data) ? response.data : [])
      setNotice(`已${skill.enabled ? '禁用' : '启用'}技能「${skill.name}」`)
    } catch (err) {
      setError(errorMessage(err, '技能配置失败'))
    } finally {
      setBusyId(null)
    }
  }

  const renderInstalled = (): JSX.Element => {
    if (pluginsLoading && !pluginList) {
      return <div className="plugin-loading"><Loader2 size={18} className="spin" /><span>正在加载插件列表…</span></div>
    }
    if (installedPlugins.length === 0) {
      return <div className="plugin-empty">还没有已安装的插件。去「插件市场」安装一个。</div>
    }
    return (
      <div className="plugin-list">
        {installedPlugins.map((entry) => {
          const id = entry.plugin.id || entry.plugin.name
          return (
            <div className="plugin-card" key={id}>
              <div className="plugin-card-main">
                <div className="plugin-card-title-row">
                  <span className="plugin-name">{entry.plugin.name}</span>
                  <span className={`plugin-badge ${entry.plugin.enabled ? 'is-enabled' : ''}`}>
                    {entry.plugin.enabled ? '已启用' : '已禁用'}
                  </span>
                  {pluginVersion(entry.plugin) ? (
                    <span className="plugin-version">{pluginVersion(entry.plugin)}</span>
                  ) : null}
                </div>
                <div className="plugin-meta">
                  {entry.marketplaceName} · {entry.marketplacePath ? '本地市场' : '远程市场'}
                </div>
              </div>
              <div className="plugin-actions">
                <button type="button" className="button subtle small" onClick={() => void openDetail(entry)}>
                  详情
                </button>
                <button
                  type="button"
                  className="button danger small"
                  onClick={() => void uninstallPlugin(entry)}
                  disabled={busyId === id}
                >
                  {busyId === id ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
                  卸载
                </button>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  const renderMarketplaces = (): JSX.Element => {
    if (pluginsLoading && !pluginList) {
      return <div className="plugin-loading"><Loader2 size={18} className="spin" /><span>正在加载插件列表…</span></div>
    }
    const results = filteredPlugins
    const visibleResults = results.slice(0, visibleCount)
    const configuredMarketplaces = pluginList?.marketplaces ?? []
    const loadErrors = pluginList?.marketplaceLoadErrors ?? []
    const totalCatalog = allPlugins.length
    const installedCount = Math.max(catalogInstalled.length, installedPlugins.length)
    return (
      <>
        <div className="plugin-market-summary">
          <div className="plugin-market-summary-text">
            <div className="plugin-market-title">OpenAI 插件市场</div>
            <div className="plugin-market-subtitle">
              {catalogLoading
                ? '正在读取远程市场…'
                : `共 ${totalCatalog.toLocaleString('zh-CN')} 个插件 · 已安装 ${installedCount} 个`}
            </div>
          </div>
          {catalogLoading ? <Loader2 size={16} className="spin" aria-hidden="true" /> : null}
        </div>
        {catalogError ? <div className="plugin-warning">{catalogError}</div> : null}

        <div className="plugin-search">
          <Search size={15} className="plugin-search-icon" aria-hidden="true" />
          <input
            className="settings-control"
            aria-label="搜索插件"
            value={searchTerm}
            placeholder={totalCatalog > 0 ? `搜索 ${totalCatalog.toLocaleString('zh-CN')} 个插件` : '搜索插件'}
            spellCheck={false}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </div>

        <div className="plugin-filter-row" role="tablist" aria-label="按市场筛选">
          <button
            type="button"
            role="tab"
            aria-selected={marketplaceFilter === 'all'}
            className={`plugin-filter-chip ${marketplaceFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setMarketplaceFilter('all')}
          >
            全部<span>{totalCatalog.toLocaleString('zh-CN')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={marketplaceFilter === 'official'}
            className={`plugin-filter-chip ${marketplaceFilter === 'official' ? 'is-active' : ''}`}
            onClick={() => setMarketplaceFilter('official')}
          >
            OpenAI 官方
            <span>
              {allPlugins
                .filter(
                  (entry) =>
                    entry.marketplaceName === 'openai-bundled' ||
                    entry.marketplaceName === 'openai-primary-runtime'
                )
                .length.toLocaleString('zh-CN')}
            </span>
          </button>
          {marketplaces.map((marketplace) => (
            <button
              type="button"
              role="tab"
              key={marketplace.name}
              aria-selected={marketplaceFilter === marketplace.name}
              className={`plugin-filter-chip ${marketplaceFilter === marketplace.name ? 'is-active' : ''}`}
              onClick={() => setMarketplaceFilter(marketplace.name)}
            >
              {marketplace.name}<span>{marketplace.count.toLocaleString('zh-CN')}</span>
            </button>
          ))}
        </div>

        {results.length === 0 ? (
          <div className="plugin-empty">
            {catalogLoading ? '正在加载插件市场…' : '没有匹配的插件'}
          </div>
        ) : (
          <div className="plugin-list">
            {visibleResults.map((entry) => {
              const id = entry.plugin.id || entry.plugin.name
              return (
                <div className="plugin-card" key={`${entry.marketplaceName}:${id}`}>
                  <div className="plugin-card-main">
                    <div className="plugin-card-title-row">
                      <span className="plugin-name">{entry.plugin.name}</span>
                      {entry.plugin.installed ? <span className="plugin-badge is-enabled">已安装</span> : null}
                      {entry.marketplaceName === 'openai-bundled' ||
                      entry.marketplaceName === 'openai-primary-runtime' ? (
                        <span className="plugin-badge is-official">官方</span>
                      ) : null}
                      {entry.plugin.authPolicy === 'ON_INSTALL' ? <span className="plugin-badge">需授权</span> : null}
                      {pluginVersion(entry.plugin) ? (
                        <span className="plugin-version">{pluginVersion(entry.plugin)}</span>
                      ) : null}
                    </div>
                    <div className="plugin-meta">
                      {entry.marketplaceName} · {entry.marketplacePath ? '本地市场' : '远程市场'}
                    </div>
                  </div>
                  <div className="plugin-actions">
                    <button type="button" className="button subtle small" onClick={() => void openDetail(entry)}>
                      详情
                    </button>
                    {!entry.plugin.installed ? (
                      <button
                        type="button"
                        className="button primary small"
                        onClick={() => void installPlugin(entry)}
                        disabled={busyId === id}
                      >
                        {busyId === id ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
                        安装
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {results.length > visibleCount ? (
          <button
            type="button"
            className="button subtle plugin-load-more"
            onClick={() => setVisibleCount((count) => count + 100)}
          >
            加载更多（还有 {(results.length - visibleCount).toLocaleString('zh-CN')} 个）
          </button>
        ) : null}

        <div className="plugin-sources-section">
          <div className="plugin-sources-heading">市场源</div>
          <div className="plugin-add-marketplace">
            <input
              className="settings-control"
              aria-label="市场来源"
              value={marketplaceSource}
              placeholder="市场来源（Git / npm / 本地路径）"
              spellCheck={false}
              onChange={(event) => setMarketplaceSource(event.target.value)}
            />
            <input
              className="settings-control"
              aria-label="市场引用"
              value={marketplaceRef}
              placeholder="分支或标签（可选）"
              spellCheck={false}
              onChange={(event) => setMarketplaceRef(event.target.value)}
            />
            <button
              type="button"
              className="button primary"
              onClick={() => void addMarketplace()}
              disabled={!marketplaceSource.trim() || busyId === 'marketplace:add'}
            >
              {busyId === 'marketplace:add' ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
              添加市场
            </button>
          </div>
          <div className="settings-actions">
            <button
              type="button"
              className="button subtle"
              onClick={() => void upgradeMarketplaces()}
              disabled={busyId === 'marketplace:upgrade:all'}
            >
              {busyId === 'marketplace:upgrade:all' ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              升级全部市场
            </button>
          </div>
          {loadErrors.length > 0 ? (
            <div className="plugin-warning">
              {loadErrors.map((entry, index) => (
                <div key={`${entry.marketplaceName ?? 'market'}-${index}`}>
                  {entry.marketplaceName ? `${entry.marketplaceName}：` : ''}{entry.message ?? '市场加载失败'}
                </div>
              ))}
            </div>
          ) : null}
          <div className="plugin-card plugin-market-remote-card">
            <div className="plugin-card-main">
              <div className="plugin-card-title-row">
                <span className="plugin-name">openai-curated-remote</span>
                <span className="plugin-badge is-enabled">内置</span>
              </div>
              <div className="plugin-meta">OpenAI 官方远程市场 · 无需添加，自动随 Codex 更新</div>
            </div>
          </div>
          {configuredMarketplaces.length === 0 ? (
            <div className="plugin-empty">还没有配置插件市场。</div>
          ) : (
            <div className="plugin-list">
              {configuredMarketplaces.map((marketplace) => (
                <div className="plugin-card" key={marketplace.name}>
                  <div className="plugin-card-main">
                    <div className="plugin-card-title-row">
                      <span className="plugin-name">{marketplace.interface?.displayName || marketplace.name}</span>
                      <span className="plugin-version">{marketplace.plugins.length} 个插件</span>
                    </div>
                    <div className="plugin-meta">{marketplace.path || '远程市场'}</div>
                  </div>
                  <div className="plugin-actions">
                    <button
                      type="button"
                      className="button subtle small"
                      onClick={() => void upgradeMarketplaces(marketplace.name)}
                      disabled={busyId === `marketplace:upgrade:${marketplace.name}`}
                    >
                      升级
                    </button>
                    <button
                      type="button"
                      className="button danger small"
                      onClick={() => void removeMarketplace(marketplace.name)}
                      disabled={busyId === `marketplace:remove:${marketplace.name}`}
                    >
                      移除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </>
    )
  }

  const renderSkills = (): JSX.Element => {
    if (skills.length === 0) {
      return <div className="plugin-empty">没有发现技能。</div>
    }
    return (
      <div className="plugin-group-list">
        {skills.map((entry) => (
          <div className="plugin-group" key={entry.cwd}>
            <div className="plugin-group-title">{entry.cwd}</div>
            {entry.errors.length > 0 ? (
              <div className="plugin-warning">
                {entry.errors.map((item, index) => (
                  <div key={`${item.path ?? 'error'}-${index}`}>{item.path ? `${item.path}：` : ''}{item.message ?? '加载失败'}</div>
                ))}
              </div>
            ) : null}
            {entry.skills.length === 0 ? <div className="plugin-empty">该目录没有技能。</div> : null}
            {entry.skills.map((skill) => {
              const id = skill.path || `${entry.cwd}:${skill.name}`
              return (
                <div className="plugin-card" key={id}>
                  <div className="plugin-card-main">
                    <div className="plugin-card-title-row">
                      <span className="plugin-name">{skill.name}</span>
                      <span className={`plugin-badge ${skill.enabled ? 'is-enabled' : ''}`}>
                        {skill.enabled ? '已启用' : '已禁用'}
                      </span>
                      <span className="plugin-version">{skill.scope}</span>
                    </div>
                    <div className="plugin-meta">{skill.description}</div>
                    {skill.pluginId ? <div className="plugin-meta">插件：{skill.pluginId}</div> : null}
                  </div>
                  <div className="plugin-actions">
                    <button
                      type="button"
                      className="button subtle small"
                      onClick={() => void toggleSkill(skill)}
                      disabled={busyId === `skill:${id}`}
                    >
                      {busyId === `skill:${id}` ? <Loader2 size={13} className="spin" /> : null}
                      {skill.enabled ? '禁用' : '启用'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    )
  }

  const renderHooks = (): JSX.Element => {
    if (hooks.length === 0) {
      return <div className="plugin-empty">没有发现 Hooks。</div>
    }
    return (
      <div className="plugin-group-list">
        {hooks.map((entry) => (
          <div className="plugin-group" key={entry.cwd}>
            <div className="plugin-group-title">{entry.cwd}</div>
            {entry.warnings.length > 0 ? (
              <div className="plugin-warning">
                {entry.warnings.map((warning, index) => <div key={index}>{warning}</div>)}
              </div>
            ) : null}
            {entry.errors.length > 0 ? (
              <div className="plugin-warning">
                {entry.errors.map((item, index) => (
                  <div key={`${item.path ?? 'error'}-${index}`}>{item.path ? `${item.path}：` : ''}{item.message ?? '加载失败'}</div>
                ))}
              </div>
            ) : null}
            {entry.hooks.length === 0 ? <div className="plugin-empty">该目录没有 Hooks。</div> : null}
            {entry.hooks.map((hook) => (
              <div className="plugin-card" key={hook.key}>
                <div className="plugin-card-main">
                  <div className="plugin-card-title-row">
                    <span className="plugin-name">{hook.eventName}</span>
                    <span className={`plugin-badge ${hook.enabled ? 'is-enabled' : ''}`}>
                      {hook.enabled ? '已启用' : '已禁用'}
                    </span>
                    <span className="plugin-version">{hook.handlerType}</span>
                  </div>
                  <div className="plugin-meta">
                    {hook.matcher ? `匹配：${hook.matcher} · ` : ''}
                    {hook.handlerType === 'command' ? hook.command : ''}
                    {hook.handlerType === 'mcpTool' ? `${hook.server} / ${hook.tool}` : ''}
                  </div>
                  {hook.pluginId ? <div className="plugin-meta">插件：{hook.pluginId}</div> : null}
                  {hook.statusMessage ? <div className="plugin-meta">{hook.statusMessage}</div> : null}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    )
  }

  const resetMcpForm = (): void => {
    setMcpName('')
    setMcpUrl('')
    setMcpCommand('')
    setMcpArgs('')
    setMcpEnv('')
    setMcpFormOpen(false)
  }

  const submitMcpAdd = async (): Promise<void> => {
    const name = mcpName.trim()
    if (!name) {
      setError('请填写 MCP 服务器名称')
      return
    }
    setMcpBusy(true)
    try {
      const env: Record<string, string> = {}
      for (const line of mcpEnv.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const index = trimmed.indexOf('=')
        if (index <= 0) continue
        env[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim()
      }
      await window.ccli.addMcpServer({
        name,
        url: mcpUrl.trim() || undefined,
        command: mcpCommand.trim() || undefined,
        args: mcpArgs.trim() ? mcpArgs.trim().split(/\s+/) : undefined,
        env: Object.keys(env).length > 0 ? env : undefined
      })
      await window.ccli.rpc('config/mcpServer/reload', {}).catch(() => undefined)
      resetMcpForm()
      await refreshWithNotice(`已添加 MCP 服务器「${name}」`)
    } catch (err) {
      setError(errorMessage(err, 'MCP 服务器添加失败'))
    } finally {
      setMcpBusy(false)
    }
  }

  const removeMcp = async (name: string): Promise<void> => {
    const confirmed = window.confirm(`确定移除 MCP 服务器「${name}」？`)
    if (!confirmed) return
    setMcpBusy(true)
    try {
      await window.ccli.removeMcpServer(name)
      await window.ccli.rpc('config/mcpServer/reload', {}).catch(() => undefined)
      await refreshWithNotice(`已移除 MCP 服务器「${name}」`)
    } catch (err) {
      setError(errorMessage(err, 'MCP 服务器移除失败'))
    } finally {
      setMcpBusy(false)
    }
  }

  const renderMcp = (): JSX.Element => {
    return (
      <>
        <div className="plugin-section-heading">
          <span>MCP 配置</span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setMcpFormOpen((open) => !open)}
          >
            {mcpFormOpen ? '取消' : '添加 MCP 服务器'}
          </button>
        </div>

        {mcpFormOpen ? (
          <div className="plugin-mcp-form">
            <input
              className="settings-control"
              aria-label="MCP 名称"
              value={mcpName}
              placeholder="名称（例如 context7）"
              spellCheck={false}
              onChange={(event) => setMcpName(event.target.value)}
            />
            <input
              className="settings-control"
              aria-label="MCP URL"
              value={mcpUrl}
              placeholder="HTTP URL（Streamable HTTP，可留空）"
              spellCheck={false}
              onChange={(event) => setMcpUrl(event.target.value)}
            />
            <input
              className="settings-control"
              aria-label="MCP 启动命令"
              value={mcpCommand}
              placeholder="stdio 启动命令（例如 npx）"
              spellCheck={false}
              onChange={(event) => setMcpCommand(event.target.value)}
            />
            <input
              className="settings-control"
              aria-label="MCP 参数"
              value={mcpArgs}
              placeholder="参数（空格分隔，例如 -y @modelcontextprotocol/server-filesystem /tmp）"
              spellCheck={false}
              onChange={(event) => setMcpArgs(event.target.value)}
            />
            <textarea
              className="settings-control plugin-mcp-env"
              aria-label="MCP 环境变量"
              value={mcpEnv}
              placeholder={'环境变量（每行一个 KEY=VALUE）'}
              spellCheck={false}
              rows={3}
              onChange={(event) => setMcpEnv(event.target.value)}
            />
            <div className="settings-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => void submitMcpAdd()}
                disabled={mcpBusy}
              >
                {mcpBusy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
                保存并重载
              </button>
            </div>
          </div>
        ) : null}

        {mcpConfigs.length === 0 ? (
          <div className="plugin-empty">还没有配置 MCP 服务器。</div>
        ) : (
          <div className="plugin-list">
            {mcpConfigs.map((server) => (
              <div className="plugin-card" key={server.name}>
                <div className="plugin-card-main">
                  <div className="plugin-card-title-row">
                    <span className="plugin-name">{server.name}</span>
                    <span className={`plugin-badge ${server.enabled ? 'is-enabled' : ''}`}>
                      {server.enabled ? '已启用' : '已禁用'}
                    </span>
                    <span className="plugin-version">{server.transportType}</span>
                  </div>
                  <div className="plugin-meta">
                    {server.url || (server.command ? [server.command, ...server.args].join(' ') : '未配置命令')}
                  </div>
                  {Object.keys(server.env).length > 0 ? (
                    <div className="plugin-meta">环境变量：{Object.keys(server.env).join('、')}</div>
                  ) : null}
                </div>
                <div className="plugin-actions">
                  <button
                    type="button"
                    className="button danger small"
                    onClick={() => void removeMcp(server.name)}
                    disabled={mcpBusy}
                  >
                    移除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="plugin-section-heading">
          <span>运行状态</span>
        </div>
        {mcpServers.length === 0 ? (
          <div className="plugin-empty">没有 MCP 运行状态。</div>
        ) : (
          <div className="plugin-list">
            {mcpServers.map((server) => {
              const tools = countTools(server)
              const resources = Array.isArray(server.resources) ? server.resources.length : 0
              return (
                <div className="plugin-card" key={`status-${server.name}`}>
                  <div className="plugin-card-main">
                    <div className="plugin-card-title-row">
                      <span className="plugin-name">{server.name}</span>
                      <span className={`plugin-badge ${server.runtimeStatus === 'connected' ? 'is-enabled' : ''}`}>
                        {server.runtimeStatus || '未知状态'}
                      </span>
                      <span className="plugin-version">{tools} 个工具</span>
                      {resources > 0 ? <span className="plugin-version">{resources} 个资源</span> : null}
                    </div>
                    <div className="plugin-meta">
                      {server.pluginId ? `插件：${server.pluginId} · ` : ''}
                      {server.httpOrigin || server.httpUrl || '本地 stdio'}
                      {server.authStatus ? ` · 认证：${server.authStatus}` : ''}
                    </div>
                    {tools > 0 ? (
                      <div className="plugin-tool-chips">
                        {Object.keys(server.tools).slice(0, 12).map((toolName) => (
                          <span className="plugin-tool-chip" key={toolName}>{toolName}</span>
                        ))}
                        {tools > 12 ? <span className="plugin-tool-chip">+{tools - 12}</span> : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </>
    )
  }

  const meta = TAB_META[tab]

  const detailModal = detailLoading || detail ? (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setDetail(null)
    }}>
      <div className="modal-card plugin-detail" role="dialog" aria-modal="true" aria-labelledby="plugin-detail-title">
        <header className="modal-header">
          <div>
            <h2 id="plugin-detail-title" className="modal-title">
              {detail?.summary.name ?? '插件详情'}
            </h2>
            <p className="modal-subtitle">
              {detail ? `${detail.marketplaceName}${pluginVersion(detail.summary) ? ` · ${pluginVersion(detail.summary)}` : ''}` : '正在加载…'}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={() => setDetail(null)} aria-label="关闭">
            <X size={17} />
          </button>
        </header>
        <div className="modal-body">
          {detailLoading ? (
            <div className="plugin-loading"><Loader2 size={18} className="spin" /><span>正在加载插件详情…</span></div>
          ) : detail ? (
            <>
              {detail.description ? <p className="plugin-detail-description">{detail.description}</p> : null}
              <div className="plugin-detail-section">
                <div className="plugin-detail-label">技能（{detail.skills.length}）</div>
                {detail.skills.length === 0 ? <div className="plugin-empty">无技能</div> : (
                  <div className="plugin-detail-list">
                    {detail.skills.map((skill) => (
                      <div className="plugin-detail-row" key={skill.name}>
                        <span className="plugin-name">{skill.name}</span>
                        <span className="plugin-meta">{skill.description}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="plugin-detail-section">
                <div className="plugin-detail-label">Hooks（{detail.hooks.length}）</div>
                {detail.hooks.length === 0 ? <div className="plugin-empty">无 Hooks</div> : (
                  <div className="plugin-detail-list">
                    {detail.hooks.map((hook) => (
                      <div className="plugin-detail-row" key={hook.key}>
                        <span className="plugin-name">{hook.eventName}</span>
                        <span className="plugin-meta">{hook.key}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="plugin-detail-section">
                <div className="plugin-detail-label">Apps（{detail.apps.length}）</div>
                {detail.apps.length === 0 ? <div className="plugin-empty">无 Apps</div> : (
                  <div className="plugin-detail-list">
                    {detail.apps.map((app) => (
                      <div className="plugin-detail-row" key={app.id}>
                        <span className="plugin-name">{app.name}</span>
                        <span className="plugin-meta">{app.description ?? ''}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="plugin-detail-section">
                <div className="plugin-detail-label">MCP 服务器（{detail.mcpServers.length}）</div>
                {detail.mcpServers.length === 0 ? <div className="plugin-empty">无 MCP 服务器</div> : (
                  <div className="plugin-tool-chips">
                    {detail.mcpServers.map((name) => <span className="plugin-tool-chip" key={name}>{name}</span>)}
                  </div>
                )}
              </div>
              <div className="plugin-detail-section">
                <div className="plugin-detail-label">定时任务（{detail.scheduledTasks?.length ?? 0}）</div>
                {(detail.scheduledTasks?.length ?? 0) === 0 ? <div className="plugin-empty">无定时任务</div> : null}
              </div>
            </>
          ) : null}
        </div>
        <footer className="modal-footer">
          <button type="button" className="button subtle" onClick={() => setDetail(null)}>关闭</button>
          {detail
            ? (() => {
                const target = allPlugins.find(
                  (entry) =>
                    entry.plugin.id === detail.summary.id ||
                    (entry.plugin.name === detail.summary.name &&
                      entry.marketplaceName === detail.marketplaceName)
                )
                if (!target) {
                  return null
                }
                return target.plugin.installed ? (
                  <button
                    type="button"
                    className="button danger"
                    onClick={() => {
                      setDetail(null)
                      void uninstallPlugin(target)
                    }}
                  >
                    <Trash2 size={14} />
                    卸载插件
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => {
                      setDetail(null)
                      void installPlugin(target)
                    }}
                  >
                    <Upload size={14} />
                    安装插件
                  </button>
                )
              })()
            : null}
        </footer>
      </div>
    </div>
  ) : null

  const panel = (
    <div className="settings-page plugins-page">
      <div className="plugins-toolbar">
        <div>
          <h1 className="settings-page-title">{meta.title}</h1>
          <p className="settings-page-subtitle">{meta.subtitle}</p>
        </div>
        <button type="button" className="button subtle small" onClick={() => void loadAll()} disabled={loading}>
          {loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
          刷新
        </button>
      </div>

      {notice ? (
        <div className="plugin-notice" role="status">
          <CheckCircle2 size={14} />
          <span>{notice}</span>
          <button type="button" className="plugin-notice-close" onClick={() => setNotice('')} aria-label="关闭提示">
            <X size={12} />
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="plugin-error" role="alert">
          {error}
          <button type="button" className="plugin-notice-close" onClick={() => setError('')} aria-label="关闭错误">
            <X size={12} />
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="plugin-loading">
          <Loader2 size={18} className="spin" />
          <span>正在加载插件数据…</span>
        </div>
      ) : (
        <>
          {tab === 'installed' ? renderInstalled() : null}
          {tab === 'marketplaces' ? renderMarketplaces() : null}
          {tab === 'skills' ? renderSkills() : null}
          {tab === 'hooks' ? renderHooks() : null}
          {tab === 'mcp' ? renderMcp() : null}
        </>
      )}
    </div>
  )

  if (embedded) {
    return (
      <>
        {panel}
        {detailModal}
      </>
    )
  }

  return (
    <div className="settings-view plugins-view" role="dialog" aria-modal="true" aria-label="插件">
      <aside className="settings-sidebar">
        <button type="button" className="settings-back" onClick={() => onClose?.()}>
          <ArrowLeft size={16} />
          <span>返回</span>
        </button>
        <div className="plugins-sidebar-title">
          <Puzzle size={16} />
          <span>插件</span>
        </div>
        <nav className="settings-nav" aria-label="插件分类">
          <div className="settings-nav-group">
            <div className="settings-nav-label">插件</div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-nav-item ${tab === item.id ? 'is-active' : ''}`}
                  onClick={() => setInternalTab(item.id)}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        </nav>
        <div className="plugins-sidebar-footer">
          <button type="button" className="button subtle small" onClick={() => void loadAll()} disabled={loading}>
            {loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
            刷新
          </button>
        </div>
      </aside>

      <main className="settings-main">{panel}</main>
      {detailModal}
    </div>
  )
}
