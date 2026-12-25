import { useEffect, useMemo, useState } from 'react'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import {
  ArrowRight,
  ChevronRight,
  MessageSquarePlus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { PageProps } from '../Desk'
import { go, openCase, query, useDebounce, useDetail, useList, useLocation } from '../api'
import { ago, languages, money, phaseNames, stamp } from '../format'
import { reasons } from '../../shared/domain'
import type { CaseListItem } from '../../shared/console'
import {
  Button,
  Tag,
  Title,
  Picker,
  Modal,
  Avatar,
  Pager,
  Loading,
  Empty,
  Failed,
  reasonOptions,
  langOptions,
} from '../components/ui'
import { CaseDetails } from '../components/Case'

const phases = [
  { label: 'All statuses', value: '' },
  { label: 'Open', value: 'open' },
  { label: 'Contacted', value: 'contacted' },
  { label: 'Disputed reports', value: 'disputed' },
  { label: 'Recovered', value: 'rescued' },
  { label: 'All dispositions', value: 'terminal' },
  ...Object.entries(phaseNames).map(([value, label]) => ({ value, label })),
]
export default function Shipments({ profile, start }: PageProps) {
  const loc = useLocation()
  const {
    page = '1',
    phase = '',
    search = '',
    brand = '',
    reason = '',
    attempt = '',
    lang = '',
    sort = 'active',
    days = '0',
    case: caseId,
  } = Object.fromEntries(loc.searchParams)
  const [term, set] = useState(search)
  const debounced = useDebounce(term)
  const [more, showMore] = useState(Boolean(lang || attempt || days !== '0'))
  const filter = { search, brand, reason, attempt, phase, lang, sort, days, page }
  const change = (v: Record<string, string>, replace = true) =>
    go(query('/shipments', { ...filter, page: '1', ...v }), replace)
  useEffect(() => {
    if (debounced !== search) change({ search: debounced })
  }, [debounced])
  const data = useList({ ...filter, limit: 15 })
  const detail = useDetail(caseId)
  const select = (id: string) => change({ case: id, page }, false)
  const rows = data.data?.items || []
  const columns = useMemo<ColumnDef<CaseListItem>[]>(
    () => [
      {
        header: 'Shipment',
        accessorKey: 'awb',
        cell: ({ row: { original: r } }) => (
          <div className="person">
            <Avatar name={r.name} />
            <div>
              <button
                className="strong mono"
                onClick={(e) => {
                  e.stopPropagation()
                  select(r.id)
                }}
              >
                {r.awb}
              </button>
              <small>
                {r.name} · {r.city}
              </small>
            </div>
          </div>
        ),
      },
      { header: 'Brand', accessorKey: 'brand' },
      {
        header: 'Issue',
        accessorKey: 'reason',
        cell: ({ row: { original: r } }) => (
          <div>
            {reasons[r.reason]}
            <small>Attempt {r.attempt}</small>
          </div>
        ),
      },
      {
        header: 'Language',
        accessorKey: 'lang',
        cell: ({ row: { original: r } }) => languages[r.lang],
      },
      {
        header: 'Amount',
        accessorKey: 'amount',
        cell: ({ row: { original: r } }) => money(r.amount),
      },
      {
        header: 'Status',
        accessorKey: 'phase',
        cell: ({ row: { original: r } }) => <Tag item={r} />,
      },
      {
        header: 'Updated',
        accessorKey: 'touched',
        cell: ({ row: { original: r } }) => <span title={stamp(r.touched)}>{ago(r.touched)}</span>,
      },
      { header: '', id: 'open', cell: () => <ChevronRight size={16} /> },
    ],
    [loc.href],
  )
  const table = useReactTable({
    columns,
    data: rows,
    getCoreRowModel: getCoreRowModel(),
    manualFiltering: true,
    manualPagination: true,
    getRowId: (r) => r.id,
  })
  const reset = () => {
    set('')
    go('/shipments', true)
  }
  return (
    <>
      <Title name="Shipments" description="Shared reports and your private trials">
        <Button variant="primary" onClick={start}>
          <MessageSquarePlus />
          Try a rescue
        </Button>
      </Title>
      <section className="card shipment-list">
        <div className="toolbar">
          <label className="field-search">
            <Search />
            <input
              aria-label="Search shipments"
              placeholder="AWB, brand or city"
              value={term}
              onChange={(e) => set(e.target.value)}
            />
            {term && (
              <button aria-label="Clear search" onClick={() => set('')}>
                <X size={14} />
              </button>
            )}
          </label>
          <Picker
            label="Brand"
            value={brand}
            options={[
              { value: '', label: 'All brands' },
              ...Object.keys(profile.policies).map((b) => ({ value: b, label: b })),
            ]}
            onChange={(brand) => change({ brand })}
          />
          <Picker
            label="Status"
            value={phase}
            options={phases}
            onChange={(phase) => change({ phase })}
          />
          <Picker
            label="Issue"
            value={reason}
            options={[{ value: '', label: 'All issues' }, ...reasonOptions]}
            onChange={(reason) => change({ reason })}
          />
          <Button
            variant={more ? 'primary' : 'outline'}
            onClick={() => showMore(!more)}
            aria-expanded={more}
          >
            <SlidersHorizontal />
            Filters
          </Button>
        </div>
        {more && (
          <div className="toolbar extra">
            <Picker
              label="Attempts"
              value={attempt}
              options={[
                { value: '', label: 'All attempts' },
                { value: '1', label: 'First attempt' },
                { value: '2', label: 'Second attempt' },
              ]}
              onChange={(attempt) => change({ attempt })}
            />
            <Picker
              label="Language"
              value={lang}
              options={[{ value: '', label: 'All languages' }, ...langOptions]}
              onChange={(lang) => change({ lang })}
            />
            <Picker
              label="Time"
              value={days}
              options={[
                { value: '0', label: 'All time' },
                { value: '1', label: 'Last 24 hours' },
                { value: '7', label: 'Last 7 days' },
                { value: '30', label: 'Last 30 days' },
              ]}
              onChange={(days) => change({ days })}
            />
            <Picker
              label="Order"
              value={sort}
              options={[
                { value: 'active', label: 'Recent activity' },
                { value: 'latest', label: 'Latest attempt' },
                { value: 'oldest', label: 'Oldest attempt' },
              ]}
              onChange={(sort) => change({ sort })}
            />
            <Button variant="link" onClick={reset}>
              Clear filters
            </Button>
          </div>
        )}
        {!data.data ? (
          data.isError ? (
            <Failed retry={data.refetch} />
          ) : (
            <Loading />
          )
        ) : !data.data.total ? (
          <Empty
            title="No shipments found"
            body="Try a different AWB or remove a filter."
            action={<Button onClick={reset}>Clear filters</Button>}
          />
        ) : (
          <>
            <div className="scroll-table">
              <table className="data-table">
                <thead>
                  {table.getHeaderGroups().map((g) => (
                    <tr key={g.id}>
                      {g.headers.map((h) => (
                        <th key={h.id}>{flexRender(h.column.columnDef.header, h.getContext())}</th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((row) => (
                    <tr key={row.id} onClick={() => select(row.id)}>
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              {...data.data}
              change={(page) => {
                change({ page: String(page) })
                window.scrollTo(0, 0)
              }}
            />
          </>
        )}
      </section>
      <Modal
        open={Boolean(caseId)}
        side
        className="shipment-drawer"
        title={detail.data?.item.awb || 'Shipment'}
        subtitle="Shipment history · IST"
        onClose={() => change({ page })}
      >
        {detail.data ? (
          <>
            <CaseDetails c={detail.data} drawer key={caseId} />
            <div className="drawer-foot">
              <Button variant="primary" onClick={() => openCase(detail.data!.item)}>
                Open in inbox <ArrowRight />
              </Button>
            </div>
          </>
        ) : detail.isError ? (
          <Failed retry={detail.refetch} />
        ) : (
          <Loading />
        )}
      </Modal>
    </>
  )
}
