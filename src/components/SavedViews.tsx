import { useEffect, useRef, useState } from 'react'
import { Bookmark, BookmarkCheck, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Button, Modal, Tip } from './ui'
import {
  describe,
  limit,
  readViews,
  signature,
  viewFrom,
  type Choices,
  type View,
} from '../shipmentViews'
const storageKey = 'rescueos:shipment-views:1'

function load(options: Choices) {
  try {
    return readViews(localStorage.getItem(storageKey), options)
  } catch {
    return []
  }
}
interface Props {
  active: View
  options: Choices
  useView: (v: View) => void
}
export function SavedViews({ active, options, useView }: Props) {
  const [shown, show] = useState(false)
  const [views, set] = useState(() => load(options))
  const [error, warn] = useState(false)
  const [removed, remember] = useState<View | null>(null)
  const undo = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const focusSaved = () =>
    requestAnimationFrame(() => list.current?.querySelector('button')?.focus())
  useEffect(() => {
    const update = (e: StorageEvent) => {
      if (e.key === storageKey || e.key === null) set(load(options))
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [options])
  const id = signature(active)
  const saved = views.some((v) => signature(v) === id)
  const labels = describe(active, options)
  const apply = (view: View) => {
    show(false)
    useView(view)
  }
  const store = (next: View[]) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next.map((v) => viewFrom(v, options))))
      warn(false)
      set(next)
      return true
    } catch {
      warn(true)
      return false
    }
  }
  function save(v: View) {
    const current = load(options)
    if (current.some((other) => signature(other) === signature(v)) || current.length >= limit) {
      set(current)
      remember(null)
      focusSaved()
      return
    }
    if (store([v, ...current])) {
      remember(null)
      focusSaved()
    }
  }
  return (
    <>
      <Button
        className="saved-trigger"
        onClick={() => {
          set(load(options))
          remember(null)
          warn(false)
          show(true)
        }}
        aria-haspopup="dialog"
      >
        {saved ? <BookmarkCheck /> : <Bookmark />} Saved views{' '}
        {views.length > 0 && <span>{views.length}</span>}
      </Button>
      <Modal
        open={shown}
        onClose={() => show(false)}
        className="saved-dialog"
        title="Saved views"
        subtitle="Keep your filters and sort order on this device. Search text and shipment IDs are never saved."
      >
        <div className="modal-content">
          {error && (
            <p className="note retry-note" role="alert">
              Browser storage is unavailable. Your saved views could not be changed.
            </p>
          )}
          <div className="current-view">
            <h3>Current view</h3>
            <p>
              {labels.length
                ? labels.join(' · ')
                : 'Select a filter or change the sort order to save a view.'}
            </p>
            {saved ? (
              <div className="already" role="status">
                <BookmarkCheck size={15} /> Saved on this device
              </div>
            ) : labels.length === 0 ? null : views.length >= limit ? (
              <p>Remove a saved view to make space for another.</p>
            ) : (
              <Button size="sm" variant="primary" onClick={() => save(active)}>
                <Plus /> Save current view
              </Button>
            )}
          </div>
          {removed && (
            <div className="removed-view">
              <span role="status">View removed</span>
              <Button variant="link" size="sm" ref={undo} onClick={() => save(removed)}>
                Undo
              </Button>
            </div>
          )}
          {views.length > 0 && (
            <div className="saved-list" ref={list}>
              <h3>Saved on this device</h3>
              {views.map((v) => {
                const name = describe(v, options).join(' · ')
                return (
                  <div key={signature(v)}>
                    <button onClick={() => apply(v)} className="saved-choice">
                      {name}
                      <ChevronRight size={16} />
                    </button>
                    <Tip text="Remove saved view">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={'Remove saved view · ' + name}
                        onClick={() => {
                          if (
                            store(
                              load(options).filter((other) => signature(other) !== signature(v)),
                            )
                          ) {
                            remember(v)
                            requestAnimationFrame(() => undo.current?.focus())
                          }
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </Tip>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}
