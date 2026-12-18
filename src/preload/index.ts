import { contextBridge, ipcRenderer } from 'electron'
import type {
  AllowedRpcMethod,
  AppSettings,
  BootstrapData,
  CcliBridge,
  CodexBridgeEvent,
  FileFilter,
  PluginCatalogResponse,
  RpcId
} from '../shared/protocol'

const bridge: CcliBridge = {
  bootstrap: () => ipcRenderer.invoke('ccli:bootstrap') as Promise<BootstrapData>,
  reconnect: () => ipcRenderer.invoke('ccli:reconnect') as Promise<BootstrapData>,
  rpc: <T = unknown>(method: AllowedRpcMethod, params?: unknown) =>
    ipcRenderer.invoke('ccli:rpc', method, params) as Promise<T>,
  listPluginCatalog: (force?: boolean) =>
    ipcRenderer.invoke('ccli:plugin-catalog', force === true) as Promise<PluginCatalogResponse>,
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
  saveSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke('ccli:save-settings', patch) as Promise<AppSettings>,
  openExternal: (url: string) => ipcRenderer.invoke('ccli:open-external', url) as Promise<void>,
  copyText: (text: string) => ipcRenderer.invoke('ccli:copy-text', text) as Promise<void>,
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
