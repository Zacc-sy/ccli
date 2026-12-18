import { useEffect, useState, type JSX } from 'react'
import { CheckCircle2, FolderOpen, Loader2, RefreshCw, X } from 'lucide-react'
import type { AppSettings, CodexStatus } from '@shared/protocol'

interface SettingsModalProps {
  settings: AppSettings
  status: CodexStatus
  appVersion: string
  platform: string
  busy: boolean
  onClose: () => void
  onChooseExecutable: () => void
  onSaveBinary: (path: string) => Promise<void>
  onReconnect: () => void
}

function statusLabel(status: CodexStatus): { label: string; detail: string; tone: string } {
  switch (status.state) {
    case 'connected':
      return {
        label: 'Codex CLI 已连接',
        detail: status.version ? `版本 ${status.version}` : '本地 app-server 运行中',
        tone: 'success'
      }
    case 'starting':
      return { label: '正在连接…', detail: '正在初始化本地 app-server', tone: 'starting' }
    case 'disconnected':
      return { label: '尚未连接', detail: status.error || '请检查可执行文件路径', tone: 'error' }
    case 'error':
    default:
      return { label: '连接异常', detail: status.error || '无法连接到本地 Codex CLI', tone: 'error' }
  }
}

export function SettingsModal({
  settings,
  status,
  appVersion,
  platform,
  busy,
  onClose,
  onChooseExecutable,
  onSaveBinary,
  onReconnect
}: SettingsModalProps): JSX.Element {
  const [binaryPath, setBinaryPath] = useState(settings.codexBinary)
  const connection = statusLabel(status)

  useEffect(() => {
    setBinaryPath(settings.codexBinary)
  }, [settings.codexBinary])

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <div className="modal-card settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="modal-header">
          <div>
            <h2 id="settings-title" className="modal-title">设置</h2>
            <p className="modal-subtitle">配置本地 Codex CLI 连接与工作目录</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭设置">
            <X size={17} />
          </button>
        </header>

        <div className="modal-body">
          <section className="modal-section">
            <div className="modal-label">连接状态</div>
            <div className={`connection-card status-${connection.tone}`}>
              <span className="connection-dot" aria-hidden="true" />
              <span className="connection-copy">
                <strong>{connection.label}</strong>
                <span>{connection.detail}</span>
              </span>
              <button
                type="button"
                className="button subtle small"
                onClick={onReconnect}
                disabled={busy || status.state === 'starting'}
              >
                {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                重新连接
              </button>
            </div>
          </section>

          <section className="modal-section">
            <div className="modal-label">Codex CLI 可执行文件</div>
            <div className="modal-input-row">
              <input
                className="text-input"
                value={binaryPath}
                onChange={(event) => setBinaryPath(event.target.value)}
                placeholder="留空则自动检测 PATH、Homebrew 等常见位置"
                aria-label="Codex CLI 可执行文件路径"
                spellCheck={false}
              />
              <button type="button" className="button subtle" onClick={onChooseExecutable}>
                <FolderOpen size={15} />
                选择文件
              </button>
            </div>
            <p className="modal-hint">
              应用会以 <code>codex app-server --listen stdio://</code> 方式启动它；保存后将自动重连。
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => void onSaveBinary(binaryPath)}
                disabled={busy}
              >
                {busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
                保存并重连
              </button>
            </div>
          </section>

          <section className="modal-section">
            <div className="modal-label">当前工作目录</div>
            <div className="settings-kv">
              <span>目录</span>
              <code title={settings.lastCwd}>{settings.lastCwd || '未设置'}</code>
            </div>
            <p className="modal-hint">在侧栏点击工作目录卡片即可切换，并会开启新会话。</p>
          </section>

          <section className="modal-section">
            <div className="modal-label">应用信息</div>
            <div className="settings-kv">
              <span>版本</span>
              <span>ccli-dsh {appVersion || '0.1.0'}</span>
            </div>
            <div className="settings-kv">
              <span>平台</span>
              <span>{platform}</span>
            </div>
          </section>
        </div>

        <footer className="modal-footer">
          <button type="button" className="button subtle" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
