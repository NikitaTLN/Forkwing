import { dialog, type BrowserWindow } from 'electron'
import { providerNames } from '../../shared/assistant'
import { Problem } from '../../shared/model'
import type { Clients } from './tasks'
import { findTool, inspect } from './installed'
import { sourceTypes } from './checkout'
import { execute } from './cli'

export function localClients(owner: () => BrowserWindow | null): Clients {
  function parent() {
    const win = owner()
    if (!win || win.isDestroyed()) throw new Problem('cancelled', 'This window is closed.')
    return win
  }
  return {
    async find(provider, custom) {
      if (!custom) return findTool(provider)
      const dialogResult = await dialog.showOpenDialog(parent(), {
        title: 'Choose the signed ' + providerNames[provider] + ' executable',
        properties: ['openFile', 'dontAddToRecent'],
        filters:
          process.platform === 'win32' ? [{ name: 'Application', extensions: ['exe'] }] : undefined,
      })
      if (dialogResult.canceled || !dialogResult.filePaths[0])
        throw new Problem('cancelled', 'No client selected.')
      return findTool(provider, dialogResult.filePaths[0])
    },
    verify: inspect,
    async choose(root) {
      const selection = await dialog.showOpenDialog(parent(), {
        title: root ? 'Choose one source file to preview' : 'Choose the local Git checkout',
        properties: [root ? 'openFile' : 'openDirectory', 'dontAddToRecent', 'noResolveAliases'],
        defaultPath: root,
        filters: root ? [{ name: 'Source and Markdown', extensions: sourceTypes }] : undefined,
      })
      if (!selection.canceled) return selection.filePaths[0]
    },
    async approve(preview) {
      const name = providerNames[preview.provider]
      const claude = preview.provider === 'claude'
      const choice = await dialog.showMessageBox(parent(), {
        type: 'question',
        title: 'Confirm local task',
        message: 'Send the previewed text through ' + name + '?',
        detail: [
          preview.project +
            ' #' +
            preview.number +
            (preview.private ? ' · Private repository' : ' · Public repository'),
          'Your request, issue title' + (preview.description ? ' and description' : ''),
          preview.file ? 'Selected source · ' + preview.file : 'No local files',
          '',
          name +
            ' ' +
            preview.version +
            ' uses its own sign-in. Your provider receives this content and may charge for usage. Only send material you are allowed to share.',
          ...(claude ? ['This use requires applicable terms with Anthropic.'] : []),
        ].join('\n'),
        ...(claude
          ? {
              checkboxLabel: 'This use is covered by the required agreement with Anthropic.',
              checkboxChecked: false,
            }
          : {}),
        buttons: ['Cancel', 'Send once'],
        cancelId: 0,
        defaultId: 0,
        noLink: true,
      })
      return choice.response === 1 && (!claude || choice.checkboxChecked)
    },
    execute,
  }
}
