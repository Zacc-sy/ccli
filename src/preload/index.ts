import { contextBridge, ipcRenderer } from 'electron'
import type {
  AllowedRpcMethod,
  AppSettings,
  BootstrapData,
  CcliBridge,
  CodexBridgeEvent,
  FileFilter,
  McpServerAddInput,
  McpServerListResponse,
  PluginCatalogResponse,
  RpcId,
  UpdateCheckResult,
  UpdateProgress
} from '../shared/protocol'

const bridge: CcliBridge = {
  bootstrap: () => ipcRenderer.invoke('ccli:bootstrap') as Promise<BootstrapData>,
  reconnect: () => ipcRenderer.invoke('ccli:reconnect') as Promise<BootstrapData>,
  rpc: <T = unknown>(method: AllowedRpcMethod, params?: unknown) =>
    ipcRenderer.invoke('ccli:rpc', method, params) as Promise<T>,
  listPluginCatalog: (force?: boolean) =>
    ipcRenderer.invoke('ccli:plugin-catalog', force === true) as Promise<PluginCatalogResponse>,
  listMcpServers: () =>
    ipcRenderer.invoke('ccli:mcp-list') as Promise<McpServerListResponse>,
  addMcpServer: (config: McpServerAddInput) =>
    ipcRenderer.invoke('ccli:mcp-add', config) as Promise<void>,
  removeMcpServer: (name: string) =>
    ipcRenderer.invoke('ccli:mcp-remove', name) as Promise<void>,
  respondServerRequest: (requestId: RpcId, result: unknown) =>
    ipcRenderer.invoke('ccli:respond-request', requestId, result) as Promise<void>,
  rejectServerRequest: (requestId: RpcId, message: string) =>
    ipcRenderer.invoke('ccli:reject-request', requestId, message) as Promise<void>,
  chooseDirectory: (defaultPath?: string) =>
    ipcRenderer.invoke('ccli:choose-directory', defaultPath) as Promise<string | null>,
  chooseExecutable: (defaultPath?: string) =>
    ipcRenderer.invoke('ccli:choose-executable', defaultPath) as Promise<string | null>,
  chooseFile: (filters?: FileFilter[]) =>
    ipcRenderer.invoke('ccli:choose-file', filters) as Promise<string | null>,
  saveImageData: (dataUrl: string, name: string) =>
    ipcRenderer.invoke('ccli:save-image-data', dataUrl, name) as Promise<{ path: string; name: string }>,
  extractFileText: (path: string) =>
    ipcRenderer.invoke('ccli:extract-file-text', path) as Promise<{
      name: string
      text: string
      truncated: boolean
    }>,
  saveSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke('ccli:save-settings', patch) as Promise<AppSettings>,
  openExternal: (url: string) => ipcRenderer.invoke('ccli:open-external', url) as Promise<void>,
  copyText: (text: string) => ipcRenderer.invoke('ccli:copy-text', text) as Promise<void>,
  notify: (title: string, body: string) =>
    ipcRenderer.invoke('ccli:notify', title, body) as Promise<void>,
  openDsh: (cwd: string) => ipcRenderer.invoke('ccli:open-dsh', cwd) as Promise<boolean>,
  checkUpdate: () =>
    ipcRenderer.invoke('ccli:check-update') as Promise<UpdateCheckResult>,
  installUpdate: (url: string) =>
    ipcRenderer.invoke('ccli:install-update', url) as Promise<void>,
  onUpdateProgress: (listener: (progress: UpdateProgress) => void) => {
    const wrapped = (_ipcEvent: Electron.IpcRendererEvent, progress: UpdateProgress) => {
      listener(progress)
    }
    ipcRenderer.on('ccli:update-progress', wrapped)
    return () => {
      ipcRenderer.removeListener('ccli:update-progress', wrapped)
    }
  },
  onEvent: (listener: (event: CodexBridgeEvent) => void) => {
    const wrapped = (_ipcEvent: Electron.IpcRendererEvent, event: CodexBridgeEvent) => {
      listener(event)
    }
    ipcRenderer.on('ccli:event', wrapped)
    return () => {
      ipcRenderer.removeListener('ccli:event', wrapped)
    }
  }
}

contextBridge.exposeInMainWorld('ccli', bridge)
