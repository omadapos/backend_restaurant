import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Menu } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { useAuth } from '../context/AuthContext'

export function Layout() {
  const { user } = useAuth()
  const [mobileNavOpen, setMobileNavOpen] = useState(true)

  const restaurantLabel = user?.restaurantSlug ?? user?.tenantSlug ?? '—'

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="fixed left-0 right-0 top-0 z-50 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 shadow-sm lg:px-6">
        <div className="flex items-center gap-3 pl-0 lg:pl-2">
          <button
            type="button"
            className="-ml-1 rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 lg:hidden"
            aria-label="Abrir menú"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <span className="text-lg" aria-hidden>🍹</span>
            <span className="text-base font-bold tracking-tight text-slate-900">Bar POS</span>
          </div>
          <span className="hidden rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200 sm:inline">
            {restaurantLabel}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white sm:flex">
            {(user?.username?.[0] ?? '?').toUpperCase()}
          </div>
          <span className="hidden text-sm font-medium text-slate-600 sm:inline">{user?.username ?? '—'}</span>
        </div>
      </header>

      <Sidebar mobileOpen={mobileNavOpen} onMobileClose={() => setMobileNavOpen(false)} />

      <main className="min-h-[calc(100vh-3.5rem)] pt-14 pl-0 lg:pl-60">
        <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
