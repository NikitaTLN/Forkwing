import { contextBridge, ipcRenderer } from 'electron'
import { commands, type Api, type Bridge } from './shared/contract'

function listen(name: string, handler: () => void) {
  const callback = () => handler()
  ipcRenderer.on(name, callback)
  return () => ipcRenderer.removeListener(name, callback)
}
const api = Object.fromEntries(
  Object.keys(commands).map((name) => [
    name,
    (input: unknown) => ipcRenderer.invoke('forkwing', name, input),
  ]),
) as Api
const bridge: Bridge = {
  ...api,
  onClose: (handler) => listen('closing', handler),
  close: (ready) => ipcRenderer.send('ready-to-close', ready),
  settings: (handler) => listen('settings', handler),
}
contextBridge.exposeInMainWorld('forkwing', bridge)
