import { bounded } from '../transport'
import { avatarPattern } from '../../shared/model'

// Ignore the source query entirely. The main process constructs the only URL we fetch.
export function avatarKey(input?: string | null) {
  const match = /^https:\/\/avatars\.githubusercontent\.com\/([^?#]+)(?:\?[^#]*)?$/.exec(input ?? '')
  return match && avatarPattern.test(match[1]) ? match[1] : undefined
}

const types = new Map([
  ['image/png', '89504e470d0a1a0a'],
  ['image/jpeg', 'ffd8ff'],
  ['image/gif', '47494638'],
  ['image/webp', '52494646'],
])

export async function fetchAvatar(key: string) {
  if (!avatarPattern.test(key)) return null
  try {
    const response = await fetch('https://avatars.githubusercontent.com/' + key + '?s=96&v=4', {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: { Accept: [...types.keys()].join(',') },
    })
    const type = response.headers.get('content-type')?.split(';')[0].trim() ?? ''
    const magic = types.get(type)
    if (!response.ok || response.redirected || !magic) {
      await response.body?.cancel()
      return null
    }
    const data = await bounded(response, 256 * 1024)
    if (data.subarray(0, magic.length / 2).toString('hex') !== magic) return null
    if (type === 'image/webp' && data.toString('ascii', 8, 12) !== 'WEBP') return null
    return 'data:' + type + ';base64,' + data.toString('base64')
  } catch {
    // Avatars are decoration. A network failure must not block reading or composing.
    return null
  }
}
