import type { PrivateBinding } from './agent/mcp'

export interface Env {
  DB: { connectionString: string }
  MCP: PrivateBinding
  ENCRYPTION_KEY: string
  ADMIN_KEY: string
  DEMO_TMS_KEY: string
  TRIAL_TMS_KEY?: string
  EVAL_ENABLED: string
}
export interface Context {
  waitUntil(promise: Promise<unknown>): void
}
