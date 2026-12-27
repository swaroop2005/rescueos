import type { Connection } from '../db/intake'
import { origin, TmsError } from './client'

// Guest tests share a dedicated sandbox allowance. Never use the desk
// credential, even when the test credential is missing or misconfigured.
export function trialKey(ctx: Connection) {
  const key = ctx.env.TRIAL_TMS_KEY?.trim()
  if (!key || key === ctx.env.DEMO_TMS_KEY.trim()) throw new TmsError('TRIAL_UNAVAILABLE', 503)
  return key
}

export function trialShipment(ctx: Connection, awb: string) {
  return ctx.vault.digest('trial-shipment:' + origin + ':' + awb, trialKey(ctx))
}
