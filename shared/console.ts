import type { Lang, Slot } from './interpret'
import type { ActionKind, Phase, Reason, Policy, Address } from './domain'

export interface CaseListItem {
  id: string
  awb: string
  brand: string
  city: string
  lang: Lang
  reason: Reason
  phase: Phase
  amount: number
  attempt: number
  outcome: string | null
  failed: string
  opened: string
  touched: string
  replied: boolean
  reminded: boolean
  disputed: boolean
  owner: 'me' | 'other' | null
  status: string
  name: string
  latest?: string
  version: number
}
export interface Message {
  id: string
  text: string
  sender: 'customer' | 'agent' | 'operator' | 'system'
  at: string
}
export interface Receipt {
  id: string
  kind: ActionKind
  status: 'verified' | 'blocked' | 'pending' | 'sending' | 'cancelled'
  attempts: number
  nextTry?: string | null
  created: string
  verified?: string
  approval: string
  summary: string
  error?: string
  event?: string
  eventAt?: string
  eventCount?: number
}
export interface Journal {
  otherAttempt?: number | null
  label: string
  actor: string
  at: string
  detail: string
}
export interface Conversation {
  item: CaseListItem
  messages: Message[]
  pending?: string
  focus?: string
  remark: string
  receipts: Receipt[]
  timeline: Journal[]
  mode: string
  hasReply: boolean
  reminder?: string
  operatorNeeded: boolean
  manualOnly: boolean
  ai: { model: string; ms: number; cost: number; turns: number }[]
}
export interface ListResponse {
  items: CaseListItem[]
  total: number
  page: number
  limit: number
}
export interface Snapshot {
  privateCount: number
  backlog: number
  onTime: number
  oldest: number | null
  silence: number
  repliedHandoffs: number
  reminders: number
  disputes: number
  verifiedActions: number
  blocked: number
  verifying: number
  total: number
  contacted: number
  replied: number
  resolved: number
  positive: number
  rate: number | null
  median: number | null
  deskMedian: number | null
  cost: number
  urgent: number
  awaiting: number
  open: number
  lastSync?: string
  history: {
    day: string
    reports: number
    contacted: number
    rate: number | null
    repeats: number
    responded: number
    rescued: number
    completed: number
    median: number | null
  }[]
  reasons: { reason: Reason; count: number }[]
  outcomes: { outcome: string; count: number }[]
}
export interface Profile {
  admin: boolean
  policies: Record<string, Policy>
  ticked?: string
  lastSync?: string
  lastSuccess?: string
  pendingWrites?: number
  blockedWrites?: number
  lastVerified?: string | null
}
export interface TrialState {
  tone: Policy['tone']
  remindAfter: number
  escalateAfter: number
  reminded: boolean
  replied: boolean
  handoff: 'action' | 'language' | null
  expires: string
  receipts: Pick<Receipt, 'kind' | 'status'>[]
}
export interface ChatState {
  trial?: TrialState
  id: string
  brand: string
  awb: string
  language: Lang
  languages: Lang[]
  allowed: Policy['allowed']
  phase: Phase
  reason: Reason
  owner: boolean
  messages: Message[]
  proposal?: ActionKind
  address?: Partial<Address>
  slot?: Slot
  date?: string
  dates: string[]
  version: number
  field?: string
  focus?: string
}

export interface EvalCase {
  id: string
  lang: Lang
  expected: string
  actual: string
  trace: string[]
  errors: string[]
  pass: boolean
}
export interface EvalRun {
  id: string
  mode: string
  at: string
  revision: string
  summary: {
    total: number
    passed: number
    distinct: number
    date: string
    pack: string
    writing?: { generated: number; reused: number; rejected: number; unavailable: number }
    reusedInputs?: number
    inference?: {
      calls: number
      errors: number
      gemma: number
      qwen: number
      estimated: number
      duration: number
    }
  }
  results: EvalCase[]
}
