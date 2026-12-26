import {
  useLayoutEffect,
  useState,
  useRef,
  forwardRef,
  type ReactNode,
  type ComponentProps,
} from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { Dialog, Popover, Select, Tooltip } from 'radix-ui'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Info,
  Inbox,
  RefreshCw,
  X,
  LoaderCircle,
} from 'lucide-react'
import { useMedia } from '../useMedia'
import { initials, phaseNames, languages } from '../format'
import type { CaseListItem } from '../../shared/console'
import { reasons } from '../../shared/domain'

export function cn(...v: ClassValue[]) {
  return twMerge(clsx(v))
}
const button = cva('btn', {
  variants: {
    variant: {
      primary: 'primary',
      outline: 'outline-btn',
      ghost: 'ghost',
      link: 'link-btn',
      danger: 'danger',
    },
    size: { sm: 'sm', md: 'md', icon: 'icon-btn' },
  },
  defaultVariants: { variant: 'outline', size: 'md' },
})
type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { busy?: boolean }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, busy, children, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      {...props}
      className={cn(button({ variant, size }), className)}
      aria-busy={busy || undefined}
      disabled={busy || props.disabled}
    >
      {busy ? <LoaderCircle className="spin" aria-label="Working" /> : null}
      {children}
    </button>
  ),
)
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={7} className="tip">
          {text}
          <Tooltip.Arrow />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
export function Help({ children }: { children: string }) {
  const touch = useMedia('(hover: none), (pointer: coarse)')
  const button = (
    <button type="button" className="help" aria-label={children}>
      <Info size={14} />
    </button>
  )
  if (!touch) return <Tip text={children}>{button}</Tip>
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{button}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={7}
          collisionPadding={12}
          side="top"
          className="tip"
          aria-label="Explanation"
        >
          {children}
          <Popover.Arrow />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
export type Option = { label: string; value: string; icon?: ReactNode }
export function Picker({
  options,
  value,
  onChange,
  label,
  icon,
  className,
  disabled = false,
}: {
  options: Option[]
  value: string
  onChange: (v: string) => void
  label: string
  icon?: ReactNode
  className?: string
  disabled?: boolean
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!open) return
    // The listbox lives in a portal. Inert prevents focus from falling through
    // to the region hidden by the open picker, including on mobile browsers.
    const parent = trigger.current?.closest<HTMLElement>('[role="dialog"],.desk,#root')
    if (!parent || parent.inert) return
    parent.inert = true
    return () => {
      parent.inert = false
    }
  }, [open])
  return (
    <Select.Root
      open={open}
      onOpenChange={setOpen}
      value={value || '__all'}
      onValueChange={(v) => onChange(v === '__all' ? '' : v)}
      disabled={disabled}
    >
      <Select.Trigger ref={trigger} className={cn('picker', className)} aria-label={label}>
        {icon}
        <Select.Value />
        <Select.Icon>
          <ChevronDown size={15} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="picker-menu"
          position="popper"
          sideOffset={6}
          align="start"
          collisionPadding={12}
        >
          <Select.ScrollUpButton>
            <ChevronUp size={14} />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {options.map((o) => (
              <Select.Item
                key={o.value || 'all'}
                value={o.value || '__all'}
                className="picker-item"
              >
                {o.icon}
                <Select.ItemText>{o.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={15} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton>
            <ChevronDown size={14} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  className,
  side = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  className?: string
  side?: boolean
}) {
  // Controlled dialogs can have multiple launchers, including menu items.
  // Return keyboard users to a connected launcher unless another dialog took over.
  const origin = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className={cn('modal', side && 'side-modal', className)}
          onOpenAutoFocus={() => {
            const active = document.activeElement
            origin.current = active instanceof HTMLElement ? active : null
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            const opener = origin.current
            if (!opener?.isConnected) return
            const dialog = document.querySelector('[role="dialog"][data-state="open"]')
            if (dialog && !dialog.contains(opener)) return
            // Radix dispatches this event after unmount. Do not move the user
            // back if they have already navigated to another live control.
            const active = document.activeElement
            if (
              active &&
              active !== document.body &&
              active.isConnected &&
              !active.closest('[data-state="closed"]')
            )
              return
            opener.focus({ preventScroll: true })
          }}
        >
          <section className="modal-head">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description className={subtitle ? 'muted' : 'sr-only'}>
                {subtitle || title}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close">
                <X />
              </Button>
            </Dialog.Close>
          </section>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Empty({
  title,
  body,
  action,
}: {
  title: string
  body?: string
  action?: ReactNode
}) {
  return (
    <div className="empty">
      <Inbox size={28} />
      <strong>{title}</strong>
      {body && <p>{body}</p>}
      {action}
    </div>
  )
}
export function Failed({ retry, message }: { retry: () => unknown; message?: string }) {
  return (
    <Empty
      title="Unable to load"
      body={message || 'Check your connection and try again.'}
      action={
        <Button size="sm" onClick={() => retry()}>
          <RefreshCw />
          Retry
        </Button>
      }
    />
  )
}
export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="loading">
      <LoaderCircle className="spin" size={19} />
      {label}
    </div>
  )
}
export function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <span aria-hidden className={cn('avatar', small && 'avatar-sm')}>
      {initials(name)}
    </span>
  )
}
export const byPhase = {
  waiting: 'gray',
  human: 'orange',
  active: 'blue',
  review: 'purple',
  syncing: 'orange',
  resolved: 'green',
  closed: 'gray',
  opted_out: 'gray',
}
export function Tag({ item }: { item: CaseListItem }) {
  const owner = item.owner === 'me' ? 'Yours' : item.owner === 'other' ? 'Assigned' : null
  return (
    <span className={cn('tag', owner ? 'blue' : byPhase[item.phase])}>
      <i />
      {owner || phaseNames[item.phase]}
    </span>
  )
}
export const icons = {
  CUSTOMER_NOT_REACHABLE: 'unreachable',
  ADDRESS_ISSUE: 'address',
  FUTURE_DELIVERY_REQUESTED: 'later',
  CUSTOMER_REFUSED: 'refused',
  COD_NOT_READY: 'cod',
}
export const reasonOptions = Object.entries(reasons).map(([value, label]) => ({ value, label }))
export const langOptions = Object.entries(languages).map(([value, label]) => ({ value, label }))
export function Pager({
  page,
  total,
  limit,
  change,
}: {
  page: number
  total: number
  limit: number
  change: (n: number) => void
}) {
  const max = Math.max(1, Math.ceil(total / limit))
  return (
    <div className="pager">
      <span>
        {total ? (page - 1) * limit + 1 : 0}–{Math.min(total, page * limit)} of{' '}
        {total.toLocaleString('en-IN')}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          disabled={page <= 1}
          onClick={() => change(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft />
        </Button>
        <span>
          {page} / {max}
        </span>
        <Button
          variant="outline"
          size="icon"
          disabled={page >= max}
          onClick={() => change(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  )
}
export function Title({
  name,
  description,
  children,
}: {
  name: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{name}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children}
    </div>
  )
}
