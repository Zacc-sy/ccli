import { AlertCircle, Loader2, RefreshCw, Settings } from 'lucide-react'
import type { JSX } from 'react'
import type { CodexStatus } from '@shared/protocol'
import { getBaseName } from '../lib/format'

interface EmptyStateProps {
  cwd: string
  status: CodexStatus
  reconnecting: boolean
  onReconnect: () => void
  onOpenSettings: () => void
}

function statusCopy(status: CodexStatus): { label: string; detail: string } {
  switch (status.state) {
    case 'connected':
      return { label: 'ccli 已就绪', detail: status.version ? `版本 ${status.version}` : '' }
    case 'starting':
      return { label: '正在启动 ccli', detail: '正在初始化本地连接…' }
    case 'disconnected':
      return { label: '尚未连接 ccli', detail: status.error || '请检查可执行文件路径并重新连接。' }
    case 'error':
    default:
      return { label: 'ccli 连接异常', detail: status.error || '无法连接到本地 ccli。' }
  }
}

export function EmptyState({
  cwd,
  status,
  reconnecting,
  onReconnect,
  onOpenSettings
}: EmptyStateProps): JSX.Element {
  const project = getBaseName(cwd)
  const connected = status.state === 'connected'
  const copy = statusCopy(status)

  return (
    <div className="empty-state">
      <div className="empty-hero">
        <img src="./icon.png" alt="" className="empty-logo" />
        <h1 className="empty-title">
          {project ? (
            <>
              我们应该在 <span className="empty-project">{project}</span> 中做些什么？
            </>
          ) : (
            <>今天想让 ccli 做些什么？</>
          )}
        </h1>

        {!connected ? (
          <div
            className={`empty-connection ${status.state === 'starting' ? 'is-starting' : 'is-error'}`}
            role="status"
          >
            {status.state === 'starting' ? <Loader2 size={16} className="spin" /> : <AlertCircle size={16} />}
            <div className="empty-connection-copy">
              <strong>{copy.label}</strong>
              <span>{copy.detail}</span>
            </div>
            {status.state !== 'starting' ? (
              <div className="empty-connection-actions">
                <button type="button" className="button primary small" onClick={onReconnect} disabled={reconnecting}>
                  {reconnecting ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                  重新连接
                </button>
                <button type="button" className="button subtle small" onClick={onOpenSettings}>
                  <Settings size={13} />
                  设置
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
