import { Problem } from '../../shared/model'
import { safeExternal } from '../../shared/validation'
import { bounded } from '../transport'

export function allowedMedia(input: string, redirect = false) {
  const url = safeExternal(input)
  if (!url) return
  const host = url.hostname
  if (host === 'github.com' && /^\/user-attachments\/assets\/[a-f0-9-]+$/i.test(url.pathname)) return url
  if (
    [
      'user-images.githubusercontent.com',
      'raw.githubusercontent.com',
      'private-user-images.githubusercontent.com',
      'camo.githubusercontent.com',
      'media.githubusercontent.com',
    ].includes(host)
  )
    return url
  if (redirect && host === 'objects.githubusercontent.com') return url
}

export async function media(url: string) {
  let dest = allowedMedia(url)
  for (let i = 0; dest && i < 4; i++) {
    const response = await fetch(dest, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif' },
    })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      dest = location ? allowedMedia(new URL(location, dest).href, true) : undefined
      continue
    }
    const mime = response.headers.get('content-type')?.split(';')[0]
    if (
      !response.ok ||
      !mime ||
      !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)
    ) {
      await response.body?.cancel()
      break
    }
    return 'data:' + mime + ';base64,' + (await bounded(response, 5 * 1024 * 1024)).toString('base64')
  }
  throw new Problem('denied', 'This attachment cannot be previewed here. Check the original on GitHub.')
}
