import { keepPreviousData, QueryClient, useQuery } from '@tanstack/react-query'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type {
  CaseListItem,
  ChatState,
  Conversation,
  ListResponse,
  Profile,
  Snapshot,
} from '../shared/console'

export const cache = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 4000,
      retry: (n, e) => n < 1 && (!(e instanceof RequestError) || e.status >= 500),
      refetchOnWindowFocus: true,
      gcTime: 3 * 60000,
    },
  },
})

export class RequestError extends Error {
  constructor(
    public code: string,
    public status: number,
    public retrySeconds = 0,
  ) {
    super(friendly[code] || 'The service is temporarily unavailable. Please try again.')
  }
}
const friendly: Record<string, string> = {
  unsafe: 'That message can’t be sent.',
  UNSAFE_REPLY:
    'Remove financial promises, links, phone numbers and requests for sensitive information.',
  IN_USE: 'Another operator is handling this chat.',
  ACTION_IN_FLIGHT: 'Please wait for the transport system to finish checking the change.',
  TOO_MANY_REQUESTS: 'Too many requests. Please wait a minute and try again.',
  NOT_FOUND: 'This case is unavailable or private to another session.',
  LINK_EXPIRED: 'This private link has expired or was already used.',
  PRIVATE_CHAT: 'Open a fresh customer link from the inbox.',
  SESSION_EXPIRED: 'The desk session expired. Refresh the page to continue.',
  MANUAL_ONLY: 'This shipment needs a person. Review the TMS timeline and resolve manually.',
  REFRESH_CASE: 'The conversation changed. Refresh and try again.',
  TURN_IN_PROGRESS: 'The previous message is still processing. Please wait.',
  CLOSED: 'This case is already closed.',
  NO_MATCH: 'No unclaimed cases match that scenario. Try another reason.',
  ACCESS_DENIED: 'That operator key was not accepted.',
  invalid_request: 'Check the form and try again.',
}
export function notifyError(e: unknown) {
  toast.error(e instanceof RequestError ? e.message : 'Couldn’t reach RescueOS. Please try again.')
}
export async function request<T>(
  path: string,
  data?: unknown,
  signal?: AbortSignal,
  previous?: T,
): Promise<T> {
  const tag = (previous as { etag?: string } | undefined)?.etag
  // A slow initial desk read can be retried safely. Keep the longer
  // verification deadline for messages and writes, which must not be replayed.
  const opening =
    data === undefined &&
    !previous &&
    (path === '/desk/profile' || path.split('?')[0] === '/desk/overview')
  const deadline = AbortSignal.timeout(opening ? 6000 : 85000)
  const r = await fetch('/api' + path, {
    method: data === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers:
      data === undefined
        ? { Accept: 'application/json', ...(tag ? { 'If-None-Match': tag } : {}) }
        : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  })
  if (r.status === 304 && tag && previous) return previous
  const json = await r.json().catch(() => null)
  // A stalled response body can time out after its 200 headers arrived.
  if (deadline.aborted) throw deadline.reason
  if (!r.ok || !json) {
    const seconds = Number(r.headers.get('Retry-After'))
    throw new RequestError(
      json?.error ?? 'NETWORK',
      r.status,
      Number.isFinite(seconds) ? Math.ceil(seconds) : 0,
    )
  }
  const revision = r.headers.get('ETag')
  if (revision && typeof json === 'object' && !Array.isArray(json)) json.etag = revision
  return json as T
}
export const query = (url: string, filter: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filter))
    if (value !== undefined && value !== '') params.set(key, String(value))
  return url + (params.size ? '?' + params : '')
}
let lastActivity = Date.now()
for (const event of ['pointerdown', 'keydown', 'scroll', 'focus'])
  window.addEventListener(
    event,
    () => {
      const resume = Date.now() - lastActivity > 120000
      lastActivity = Date.now()
      if (resume) void cache.refetchQueries({ type: 'active', stale: true })
    },
    { passive: true },
  )
export function useLive<T>(path: string | undefined, seconds: number, retain = false) {
  const result = useQuery<T>({
    queryKey: [path],
    enabled: !!path,
    placeholderData: retain ? keepPreviousData : undefined,
    queryFn: ({ signal }) => request<T>(path!, undefined, signal, cache.getQueryData<T>([path])),
    refetchInterval: (q) => {
      const idle = Date.now() - lastActivity
      if (idle > 600000) return false
      const value = q.state.data as ChatState | Conversation | undefined
      if (value && path && (path.startsWith('/chat/') || path.startsWith('/desk/cases/'))) {
        const phase = 'item' in value ? value.item.phase : value.phase
        const pending =
          'receipts' in value &&
          value.receipts.some((r) => ['pending', 'sending'].includes(r.status))
        if (['closed', 'resolved', 'opted_out'].includes(phase) && !pending) return false
      }
      return idle > 120000 ? Math.max(60, seconds) * 1000 : seconds * 1000
    },
  })
  if (result.error instanceof RequestError && [403, 404, 410].includes(result.error.status))
    return { ...result, data: undefined }
  return result
}
// Signal only that something changed. Each tab rechecks its own authorised
// queries and receives a 304 for unchanged cases. No IDs or content cross tabs.
const changes =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('rescueos') : undefined
changes?.addEventListener('message', (e) => {
  if (e.data === 'changed')
    void cache.invalidateQueries({
      predicate: (q) => /^\/(desk|chat)\//.test(String(q.queryKey[0])),
      refetchType: document.hidden ? 'none' : 'active',
    })
})
export function reloadDesk() {
  changes?.postMessage('changed')
  return cache.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/desk/') })
}
export const useProfile = () => useLive<Profile>('/desk/profile', 60)
export const useMetrics = (filters: Record<string, number | string> = {}) =>
  useLive<Snapshot>(query('/desk/overview', filters), 45)
export const useList = (
  filters: Record<string, number | string>,
  seconds = 30,
  active = true,
  retain = false,
) => useLive<ListResponse>(active ? query('/desk/cases', filters) : undefined, seconds, retain)
export const useDetail = (id?: string) =>
  useLive<Conversation>(id ? '/desk/cases/' + id : undefined, 7)
export const useChat = (id?: string) => useLive<ChatState>(id ? '/chat/' + id : undefined, 5)
export function useDebounce(text: string, ms = 260) {
  const [input, set] = useState(text)
  useEffect(() => {
    const t = setTimeout(() => set(text), ms)
    return () => clearTimeout(t)
  }, [text, ms])
  return input
}
export function go(to: string, replace = false) {
  if (replace) history.replaceState(null, '', to)
  else history.pushState(null, '', to)
  window.dispatchEvent(new Event('popstate'))
}
const subscribe = (fn: () => void) => {
  window.addEventListener('popstate', fn)
  return () => window.removeEventListener('popstate', fn)
}
export function useLocation() {
  const path = useSyncExternalStore(subscribe, () => location.pathname + location.search)
  return new URL(path, location.origin)
}
export function openCase(row: Pick<CaseListItem, 'id'>) {
  go('/inbox/' + row.id)
}
export type LinkReply = { id: string; token: string; name: string }
export function linkURL(r: LinkReply) {
  return location.origin + '/chat/' + r.id + '#' + r.token
}
