import { useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Tag, Package, Wine, Armchair, BarChart3,
  LogOut, ChevronDown, Store, ChevronRight, Users, IdCard, Settings,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { authApi, type RestaurantOption } from '../api/auth.api'

type NavLinkItem = {
  to: string
  label: string
  icon: typeof LayoutDashboard
  end?: boolean
  adminOnly?: boolean
}

const links: NavLinkItem[] = [
  { to: '/', label: 'Panel', icon: LayoutDashboard, end: true },
  { to: '/categories', label: 'Categorías', icon: Tag },
  { to: '/products', label: 'Productos', icon: Package },
  { to: '/measures', label: 'Medidas', icon: Wine },
  { to: '/tables', label: 'Mesas', icon: Armchair },
  { to: '/reports', label: 'Reportes', icon: BarChart3 },
  { to: '/users', label: 'Usuarios', icon: Users, adminOnly: true },
  { to: '/waiters', label: 'Meseros', icon: IdCard, adminOnly: true },
  { to: '/settings', label: 'Configuración', icon: Settings, adminOnly: true },
]

type SidebarProps = {
  mobileOpen?: boolean
  onMobileClose?: () => void
}

export function Sidebar({ mobileOpen = true, onMobileClose }: SidebarProps) {
  const { user, switchRestaurant, logout } = useAuth()
  const touchStartX = useRef(0)
  const touchStartY = useRef(0)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([])
  const [loadingRestaurants, setLoadingRestaurants] = useState(false)
  const [switching, setSwitching] = useState(false)

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX
    touchStartY.current = e.touches[0].clientY
  }
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!onMobileClose || !mobileOpen) return
    const t = e.changedTouches[0]
    const dx = touchStartX.current - t.clientX
    const dy = Math.abs(touchStartY.current - t.clientY)
    if (dx > 56 && dx > dy) onMobileClose()
  }

  const openPicker = async () => {
    if (!user?.tenantSlug) return
    setPickerOpen(true)
    if (restaurants.length > 0) return
    setLoadingRestaurants(true)
    try {
      const list = await authApi.getRestaurantsForTenant(user.tenantSlug)
      setRestaurants(list)
    } catch {
      setRestaurants([])
    } finally {
      setLoadingRestaurants(false)
    }
  }

  const handleSwitch = async (slug: string) => {
    if (slug === user?.restaurantSlug) { setPickerOpen(false); return }
    setSwitching(true)
    try {
      await switchRestaurant(slug)
      setPickerOpen(false)
    } catch {
      // error manejado por interceptor
    } finally {
      setSwitching(false)
    }
  }

  useEffect(() => {
    if (!pickerOpen) return
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-restaurant-picker]')) setPickerOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [pickerOpen])

  const restaurantName = user?.restaurantSlug ?? user?.tenantSlug ?? '—'

  return (
    <aside
      className={`fixed left-0 top-14 z-40 flex h-[calc(100vh-3.5rem)] w-60 flex-col bg-[#0f172a] transition-transform duration-200 ease-out ${
        mobileOpen ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full'
      }`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2 pt-3">
        {links
          .filter((item) => {
            if (!item.adminOnly) return true
            const r = user?.role
            return r === 'admin' || r === 'super'
          })
          .map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => onMobileClose?.()}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
                isActive
                  ? 'bg-white/12 text-white'
                  : 'text-slate-400 hover:bg-white/6 hover:text-slate-200'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={`h-4 w-4 shrink-0 transition-opacity ${isActive ? 'opacity-100' : 'opacity-60'}`} />
                <span>{label}</span>
                {isActive && <ChevronRight className="ml-auto h-3.5 w-3.5 opacity-40" />}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-white/8 p-2 pb-3 space-y-0.5">
        {/* Selector de restaurante */}
        <div data-restaurant-picker className="relative">
          <button
            type="button"
            onClick={() => void openPicker()}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-400 transition-all hover:bg-white/6 hover:text-slate-200"
          >
            <Store className="h-4 w-4 shrink-0 opacity-70" />
            <span className="flex-1 truncate text-left text-xs font-medium">{restaurantName}</span>
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} />
          </button>

          {pickerOpen && (
            <div className="absolute bottom-full left-0 mb-1 w-full rounded-xl border border-slate-700 bg-slate-900 py-1 shadow-lg">
              {loadingRestaurants ? (
                <div className="flex items-center gap-2 px-3 py-2">
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-400 border-t-transparent" />
                  <span className="text-xs text-slate-400">Cargando…</span>
                </div>
              ) : restaurants.length === 0 ? (
                <p className="px-3 py-2 text-xs text-slate-500">Sin restaurantes</p>
              ) : (
                restaurants.map((r) => (
                  <button
                    key={r.slug}
                    type="button"
                    disabled={switching}
                    onClick={() => void handleSwitch(r.slug)}
                    className={`flex w-full items-center gap-2 px-3 py-2.5 text-sm transition-colors ${
                      r.slug === user?.restaurantSlug
                        ? 'bg-brand-600/20 text-white'
                        : 'text-slate-300 hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    {r.slug === user?.restaurantSlug && <span className="h-1.5 w-1.5 rounded-full bg-brand-400" />}
                    <span className={r.slug === user?.restaurantSlug ? '' : 'ml-3.5'}>{r.name}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Usuario */}
        <div className="flex items-center gap-2.5 px-3 py-1.5">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
            {(user?.username?.[0] ?? '?').toUpperCase()}
          </div>
          <span className="truncate text-xs font-medium text-slate-500">{user?.username}</span>
        </div>

        {/* Logout */}
        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 transition-all hover:bg-red-500/10 hover:text-red-400"
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </button>
      </div>
    </aside>
  )
}
