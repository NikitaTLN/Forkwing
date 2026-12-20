import { afterEach, describe, expect, it, vi } from 'vitest'
import { avatarKey, fetchAvatar } from '../src/main/github/avatar'
import { person } from '../src/main/github/types'
import { harness, me } from './harness'

const payload =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
const image = () =>
  new Response(Buffer.from(payload, 'base64'), {
    headers: { 'content-type': 'image/png; charset=binary' },
  })
describe('public GitHub avatars', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  it('recognizes users and installed apps without passing arbitrary URLs to the renderer', () => {
    const base = 'https://avatars.githubusercontent.com'
    expect(person.parse({ ...me, avatar_url: base + '/u/111?u=ignored&v=4' })).toEqual({
      ...me,
      avatar: 'u/111',
    })
    expect(avatarKey(base + '/in/1234?v=4')).toBe('in/1234')
    for (const path of [
      '/u/1/../../other',
      '/u/111.svg',
      '/u/1%2F2',
      '/x/1',
      '@test.invalid/u/1',
      '.invalid/u/111',
      '/u/111#test',
      '/u/0',
      '/u/1234567890123456',
    ])
      expect(avatarKey(base + path)).toBeUndefined()
  })
  it('only downloads the fixed thumbnail without credentials or redirects', async () => {
    const request = vi.fn().mockResolvedValue(image())
    vi.stubGlobal('fetch', request)
    const { connect, invoke } = harness()
    const scope = await connect()
    await expect(invoke('avatar', { session: scope.session, key: 'u/111' })).resolves.toBe(
      'data:image/png;base64,' + payload,
    )
    expect(request).toHaveBeenCalledWith(
      'https://avatars.githubusercontent.com/u/111?s=96&v=4',
      expect.objectContaining({
        credentials: 'omit',
        redirect: 'error',
        headers: { Accept: expect.any(String) },
      }),
    )
    for (const key of ['u/3/../abc', 'https://test.invalid', 'u/123?token=x', 'u/111\n'])
      await expect(invoke('avatar', { session: scope.session, key })).rejects.toMatchObject({
        code: 'invalid',
      })
    const demo = await invoke('connect', { mode: 'demo' })
    expect(await invoke('avatar', { session: demo.key, key: 'u/111' })).toBeNull()
    expect(request).toHaveBeenCalledTimes(1)
  })
  it('falls back to initials for network errors, markup, size limits and invalid media', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }))
      .mockResolvedValueOnce(
        new Response(Buffer.alloc(256 * 1024 + 1), { headers: { 'content-type': 'image/png' } }),
      )
      .mockResolvedValueOnce(new Response('<svg/>', { headers: { 'content-type': 'image/png' } }))
      .mockResolvedValueOnce(new Response('RIFF1234WAVE', { headers: { 'content-type': 'image/webp' } }))
    vi.stubGlobal('fetch', request)
    for (let i = 0; i < 5; i++) expect(await fetchAvatar('u/111')).toBeNull()
  })
  it('discards a late response from a previous session', async () => {
    let respond!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      respond = resolve
    })
    vi.stubGlobal('fetch', () => pending)
    const { connect, invoke } = harness()
    const scope = await connect()
    const result = invoke('avatar', { session: scope.session, key: 'u/111' })
    await invoke('leave', { session: scope.session, mode: 'keep' })
    respond(image())
    await expect(result).rejects.toMatchObject({ code: 'cancelled' })
  })
})
