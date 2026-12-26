import { useEffect, useMemo, useState } from 'react'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import {
  ArrowRight,
  ChevronRight,
  LoaderCircle,
  MessageCirclePlus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { PageProps } from '../Desk'
import { go, openCase, query, useDetail, useList, useLocation } from '../api'
import { ago, languages, money, stamp } from '../format'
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
} from '../components/ui'
import { CaseDetails } from '../components/Case'

import { SavedViews } from '../components/SavedViews'
import { choices, criteria, defaults, viewFrom, type View } from '../shipmentViews'
import '../shipments.css'

export default function Shipments({ profile, start }: PageProps) {
  const loc = useLocation()
  const { page = '1', search = '', case: caseId } = Object.fromEntries(loc.searchParams)
  const options = useMemo(() => choices(Object.keys(profile.policies)), [profile.policies])
  const view = viewFrom(Object.fromEntries(loc.searchParams), options)
  const { brand, reason, attempt, phase, lang, sort, days } = view
  const [term, set] = useState(search)
  const extra =
    Number(!!lang) + Number(!!attempt) + Number(days !== '0') + Number(sort !== 'active')
  const [more, showMore] = useState(!!extra)
  const filter = { search, brand, reason, attempt, phase, lang, sort, days, page }
  const change = (f: Record<string, string>, replace = true) =>
    go(query('/shipments', { ...filter, page: '1', ...f }), replace)
  useEffect(() => set(search), [search])
  useEffect(() => {
    if (term === search) return
    const timer = window.setTimeout(() => change({ search: term }), 240)
    return () => clearTimeout(timer)
  }, [term, loc.href])
  const data = useList({ ...filter, limit: 15 }, 30, true, true)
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
  const useView = (v: View) => {
    set('')
    showMore(Boolean(v.attempt || v.lang || v.days !== '0' || v.sort !== 'active'))
    change({ ...v, search: '' }, false)
  }
  const reset = () => {
    set('')
    go('/shipments', true)
  }
  return (
    <>
      <Title name="Shipments" description="Shared reports and your private trials">
        <Button variant="primary" onClick={start}>
          <MessageCirclePlus />
          Try a rescue
        </Button>
      </Title>
      <section className="shipment-list">
        <div className="shipment-toolbar">
          <div className="field-search">
            {data.isPlaceholderData ? <LoaderCircle className="spin" /> : <Search />}
            <span className="sr-only" role="status">
              {data.isPlaceholderData ? 'Updating shipments…' : ''}
            </span>
            <input
              aria-label="Search shipments"
              placeholder="AWB, brand or city"
              value={term}
              maxLength={64}
              onChange={(e) => set(e.target.value)}
            />
            {term && (
              <button aria-label="Clear search" className="clear-field" onClick={() => set('')}>
                <X size={14} />
              </button>
            )}
          </div>
          <Picker
            label="Brand"
            value={brand}
            options={options.brand}
            onChange={(brand) => change({ brand })}
          />
          <Picker
            label="Status"
            value={phase}
            options={options.phase}
            onChange={(phase) => change({ phase })}
          />
          <Picker
            label="Issue"
            value={reason}
            options={options.reason}
            onChange={(reason) => change({ reason })}
          />
          <Button className="more-filters" onClick={() => showMore(!more)} aria-expanded={more}>
            <SlidersHorizontal />
            Filters{extra > 0 && <span>{extra}</span>}
          </Button>
          <SavedViews active={view} options={options} useView={useView} />
        </div>
        {more && (
          <div className="more-toolbar">
            <Picker
              label="Attempts"
              value={attempt}
              options={options.attempt}
              onChange={(attempt) => change({ attempt })}
            />
            <Picker
              label="Language"
              value={lang}
              options={options.lang}
              onChange={(lang) => change({ lang })}
            />
            <Picker
              label="Time"
              value={days}
              options={options.days}
              onChange={(days) => change({ days })}
            />
            <Picker
              label="Order"
              value={sort}
              options={options.sort}
              onChange={(sort) => change({ sort })}
            />
          </div>
        )}
        {criteria.some((k) => view[k] !== defaults[k]) || search ? (
          <div className="applied">
            {criteria
              .filter((k) => view[k] !== defaults[k])
              .map((k) => {
                const label = options[k].find((o) => o.value === view[k])?.label
                return (
                  <button
                    key={k}
                    aria-label={'Remove filter · ' + label}
                    onClick={() => change({ [k]: defaults[k] })}
                  >
                    {label}
                    <X size={13} />
                  </button>
                )
              })}
            <Button variant="link" onClick={reset}>
              Clear filters
            </Button>
          </div>
        ) : null}
        <div
          className="shipment-results"
          inert={data.isPlaceholderData}
          aria-busy={data.isPlaceholderData}
        >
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
                          <th scope="col" key={h.id}>
                            {h.column.id === 'open' ? (
                              <span className="sr-only">Details</span>
                            ) : (
                              flexRender(h.column.columnDef.header, h.getContext())
                            )}
                          </th>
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
        </div>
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
