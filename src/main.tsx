import { createRoot } from 'react-dom/client'
import { Component, lazy, Suspense, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { Tooltip } from 'radix-ui'
import { cache, useLocation } from './api'
import './styles.css'
import './workspace.css'
import './chat.css'

const Desk = lazy(() => import('./Desk'))
const Customer = lazy(() => import('./views/Customer'))
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <main className="center-page">
          <img width="44" src="/mark.svg" alt="" />
          <h1>Something went wrong</h1>
          <button className="btn" onClick={() => window.location.reload()}>
            Reload RescueOS
          </button>
        </main>
      )
    return this.props.children
  }
}
function App() {
  const { pathname } = useLocation()
  const id = pathname.match(/^\/chat\/([a-f0-9-]{36})$/i)?.[1]
  return (
    <QueryClientProvider client={cache}>
      <Tooltip.Provider delayDuration={260}>
        <Suspense
          fallback={
            <div className="center-page">
              <img src="/mark.svg" alt="Loading RescueOS" width="48" />
            </div>
          }
        >
          {id ? <Customer id={id} key={id} /> : <Desk />}
        </Suspense>
        <Toaster position="bottom-center" richColors closeButton />
      </Tooltip.Provider>
    </QueryClientProvider>
  )
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <App />
  </Boundary>,
)
