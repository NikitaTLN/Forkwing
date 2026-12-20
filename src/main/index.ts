import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  safeStorage,
  session,
  shell,
} from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { Service, type Platform } from './service'
import { Store } from './store'
import { decisions, Problem } from '../shared/model'
import { findCli, cliPublication } from './transport'
import { localClients } from './assistant/native'

declare const __FORKWING_CLIENT_ID__: string
const origin = 'forkwing://app/'
const policy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ')
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
protocol.registerSchemesAsPrivileged([
  { scheme: 'forkwing', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
app.setName('Forkwing Preview')
if (!app.isPackaged && process.env.FORKWING_TEST_PROFILE)
  app.setPath('userData', process.env.FORKWING_TEST_PROFILE)
let win: BrowserWindow | null = null
let store: Store
let service: Service
let closing = false
let requested = false

// A new Windows profile can encrypt before Electron has persisted its DPAPI
// metadata. Committing in that interval can leave a permanently unreadable row.
let windowsProfileReady = false
async function waitForWindowsProfile() {
  if (process.platform !== 'win32' || windowsProfileReady) return
  const file = path.join(app.getPath('userData'), 'Local State')
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const state = JSON.parse(await readFile(file, 'utf8'))
      if (
        typeof state?.os_crypt?.encrypted_key === 'string' &&
        state.os_crypt.encrypted_key.length > 0
      ) {
        windowsProfileReady = true
        return
      }
    } catch {
      // The first settings write may still be pending. Never log profile data.
    }
    await delay(125)
  }
  throw new Problem(
    'storage',
    'Windows has not finished protecting this profile. Keep Forkwing open and retry.',
  )
}

async function protect() {
  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Problem('storage', 'Unlock your system keychain to save private work.')
}
function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return (
    win &&
    !win.isDestroyed() &&
    event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame &&
    event.senderFrame.url === origin
  )
}
async function open(target: URL) {
  if (!win) return false
  const confirm = await dialog.showMessageBox(win, {
    type: 'question',
    title: 'Open in browser?',
    message: 'Open ' + target.hostname + ' in your browser?',
    detail: target.href,
    buttons: ['Cancel', 'Open in browser'],
    cancelId: 0,
    defaultId: 0,
    noLink: true,
  })
  if (confirm.response !== 1) return false
  await shell.openExternal(target.href)
  return true
}
async function exportDrafts(contents: string) {
  if (!win) return false
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export unencrypted drafts',
    defaultPath: 'Forkwing drafts.json',
    filters: [{ name: 'Draft archive', extensions: ['json'] }],
  })
  if (canceled || !filePath) return false
  await writeFile(filePath, contents, { mode: 0o600, flag: 'wx' })
  return true
}
const bindCliWrite: NonNullable<Platform['bindCliWrite']> = async (login, project, action) => {
  const cli = findCli()
  if (!cli) throw new Problem('missing', 'Reconnect GitHub CLI to publish.')
  return cliPublication(cli, login, async () => {
    if (!win) return false
    const target = project.fullName + (action.kind === 'new' ? '' : ' #' + action.number)
    const verb =
      action.kind === 'review'
        ? decisions[action.decision]
        : action.kind === 'new'
          ? 'Create issue'
          : action.kind === 'triage'
            ? 'Update issue'
            : 'Publish reply'
    const decision = await dialog.showMessageBox(win, {
      type: 'question',
      title: 'Confirm GitHub account',
      message: verb + ' as @' + login + '?',
      detail:
        target +
        (project.private ? ' · Private repository' : ' · Public repository') +
        '\n\nTo keep this submission tied to your account, Forkwing will request its token from GitHub CLI. It stays in memory for this operation and is sent only to api.github.com.',
      buttons: ['Cancel', 'Allow once and publish'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    return decision.response === 1
  })
}
function menu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Forkwing',
      submenu: [
        {
          label: 'Appearance…',
          accelerator: 'CmdOrCtrl+,',
          click: () => win?.webContents.send('settings'),
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
function windowForApp() {
  if (win) return
  closing = requested = false
  const mac = process.platform === 'darwin'
  win = new BrowserWindow({
    title: 'Forkwing',
    width: 1260,
    height: 850,
    minWidth: 380,
    minHeight: 500,
    show: false,
    backgroundColor: '#0b1325',
    icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  })
  const window = win
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  window.webContents.on('render-process-gone', () => {
    closing = true
    window.close()
  })
  window.once('ready-to-show', () => window.show())
  window.on('close', (event) => {
    if (closing || window.webContents.isDestroyed() || window.webContents.isLoadingMainFrame()) return
    event.preventDefault()
    if (!requested) {
      requested = true
      window.webContents.send('closing')
    }
  })
  window.on('closed', () => {
    service.stopTasks()
    win = null
  })
  void window.loadURL(origin)
}
async function launch() {
  await app.whenReady()
  protocol.handle('forkwing', async (request) => {
    const location = new URL(request.url)
    if (
      location.hostname !== 'app' ||
      request.method !== 'GET' ||
      !/^\/(?:index\.html|assets\/[\w.-]+)?$/.test(location.pathname)
    )
      return new Response(null, { status: 404 })
    const file = location.pathname === '/' ? 'index.html' : location.pathname.slice(1)
    const type = mime[path.extname(file)]
    if (!type) return new Response(null, { status: 404 })
    try {
      return new Response(new Uint8Array(await readFile(path.join(__dirname, 'ui', file))), {
        headers: {
          'Content-Type': type,
          'Content-Security-Policy': policy,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  )
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.on('will-download', (event) => event.preventDefault())
  store = new Store(path.join(app.getPath('userData'), 'forkwing.sqlite'), {
    async encrypt(value) {
      await protect()
      const data = await safeStorage.encryptStringAsync(value)
      await waitForWindowsProfile()
      return data
    },
    async decrypt(value) {
      await protect()
      return (await safeStorage.decryptStringAsync(value)).result
    },
  })
  service = new Service(store, {
    clients: localClients(() => win),
    open,
    exportDrafts,
    bindCliWrite,
    cli: findCli(),
    clientId: __FORKWING_CLIENT_ID__,
  })
  ipcMain.handle('forkwing', (event, method: unknown, input: unknown) => {
    if (!trusted(event) || typeof method !== 'string')
      return { ok: false, code: 'denied', message: 'Untrusted view.' }
    return service.invoke(method, input)
  })
  ipcMain.on('ready-to-close', async (event, ready: unknown) => {
    if (!trusted(event) || !requested) return
    requested = false
    if (ready === true && !service.publishing) {
      await store.idle()
      closing = true
      win?.close()
    }
  })
  menu()
  windowForApp()
  app.on('activate', windowForApp)
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => store.close())
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    win?.restore()
    win?.focus()
  })
  launch().catch(() => {
    dialog.showErrorBox(
      'Forkwing could not start',
      'Close other copies and check access to the profile folder. Your saved work has not been reset.',
    )
    app.quit()
  })
}
