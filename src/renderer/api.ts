import type { Bridge, Input, Op, Outputs, Response } from '../shared/contract'
import { Problem } from '../shared/model'
declare global {
  interface Window {
    forkwing: Bridge
  }
}
export async function call<K extends Op>(key: K, input: Input<K>): Promise<Outputs[K]> {
  const invoke = window.forkwing[key] as (input: Input<K>) => Promise<Response<Outputs[K]>>
  const response = await invoke(input)
  if (!response.ok) {
    if ((response.code === 'expired' || response.code === 'revoked') && 'session' in input) {
      window.dispatchEvent(
        new CustomEvent('session-expired', { detail: { session: input.session, code: response.code } }),
      )
    }
    throw new Problem(response.code, response.message)
  }
  return response.value
}
