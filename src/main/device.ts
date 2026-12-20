import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { Problem } from '../shared/model'
import { bounded } from './transport'

const code = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1).max(64),
  expires_in: z.number().positive(),
  interval: z.number().positive().optional(),
})
const result = z.object({
  access_token: z.string().optional(),
  expires_in: z.number().optional(),
  error: z.string().optional(),
  interval: z.number().optional(),
})
type Attempt = {
  id: string
  clientId: string
  device: string
  expires: number
  interval: number
  next: number
  busy: boolean
}
type Post = (url: string, params: Record<string, string>, signal: AbortSignal) => Promise<unknown>
const post: Post = async (url, params, signal) => {
  try {
    const response = await fetch('https://github.com/login/' + url, {
      method: 'POST',
      body: new URLSearchParams(params),
      redirect: 'error',
      headers: { Accept: 'application/json', 'User-Agent': 'Forkwing-Desktop' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    })
    if (response.status === 429)
      throw new Problem('rate', 'GitHub asked us to wait. Try connecting later.')
    return JSON.parse((await bounded(response, 32_768)).toString('utf8'))
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem('offline', 'Could not contact GitHub. Check the connection and try again.')
  }
}
export class DeviceFlow {
  private attempt?: Attempt
  private controller = new AbortController()
  constructor(private send: Post = post) {}
  cancel() {
    this.attempt = undefined
    this.controller.abort()
    this.controller = new AbortController()
  }
  private cancelled() {
    return new Problem('cancelled', 'Sign-in canceled.')
  }
  async start(clientId: string) {
    this.cancel()
    const { signal } = this.controller
    const response = code.safeParse(await this.send('device/code', { client_id: clientId }, signal))
    if (signal.aborted) throw this.cancelled()
    if (!response.success)
      throw new Problem(
        'invalid',
        'Check the client ID and enable device flow in the GitHub App settings.',
      )
    const { device_code, user_code, expires_in, interval = 5 } = response.data
    const delay = Math.max(1, interval) * 1000
    const id = randomUUID(),
      expires = Date.now() + expires_in * 1000
    this.attempt = {
      id,
      clientId,
      device: device_code,
      expires,
      interval: delay,
      next: Date.now() + delay,
      busy: false,
    }
    return { attempt: id, userCode: user_code, expires }
  }
  async poll(id: string) {
    const current = this.attempt
    if (!current || current.id !== id) throw this.cancelled()
    if (current.expires <= Date.now()) {
      this.cancel()
      throw new Problem('expired', 'Sign-in expired. Start a new request.')
    }
    if (current.next > Date.now() || current.busy) return null
    current.busy = true
    const { signal } = this.controller
    try {
      const raw = await this.send(
        'oauth/access_token',
        {
          client_id: current.clientId,
          device_code: current.device,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        },
        signal,
      )
      if (signal.aborted || current !== this.attempt) throw this.cancelled()
      const response = result.safeParse(raw)
      if (!response.success) throw new Problem('failed', 'GitHub could not verify this connection.')
      const { access_token, expires_in, error, interval } = response.data
      if (error === 'authorization_pending') return null
      if (error === 'slow_down') {
        current.interval = Math.max(current.interval + 5000, (interval ?? 0) * 1000)
        return null
      }
      this.attempt = undefined
      if (error === 'access_denied')
        throw new Problem('denied', 'Access was not granted. Check account and organization settings.')
      if (error === 'expired_token' || current.expires <= Date.now())
        throw new Problem('expired', 'Sign-in expired. Start a new request.')
      if (!access_token || error)
        throw new Problem('failed', 'GitHub did not authorize this app. Verify its registration.')
      return {
        token: access_token,
        expires: expires_in ? Date.now() + expires_in * 1000 : undefined,
        clientId: current.clientId,
      }
    } finally {
      current.busy = false
      current.next = Date.now() + current.interval
    }
  }
}
