export type PrintStation = 'bar' | 'kitchen' | 'none'

export interface Category {
  id: number
  name: string
  color: string
  icon: string
  sortOrder: number
  isBottleCategory: boolean
  active: boolean
  printStation: PrintStation
}

export interface Product {
  id: number
  categoryId: number | null
  name: string
  price: number
  active: boolean
  imageUrl?: string | null
  measures?: Measure[]
}

export interface Measure {
  id: number
  productId: number
  measureName: string
  price: number
  sortOrder: number
}

export interface BarTable {
  id: number
  name: string
  capacity: number
  active: boolean
  createdAt?: string
}

/** Usuario del panel (login con contraseña). */
export interface DashboardUser {
  id: number
  username: string
  role: string | null
  active: boolean | null
  createdAt?: string | null
}

/** Mesero del POS (listado sin PIN). */
export interface WaiterRow {
  id: number
  name: string
  code: string | null
  active: boolean | null
  createdAt?: string | null
}

export interface ApiEnvelope<T> {
  success: boolean
  data?: T
  error?: string
  code?: string
}

export interface ReportSummary {
  from: string
  to: string
  orderCount: number
  itemCount: number
  totalRevenue: number
  averageTicket: number
}

export interface ReportByCategory {
  categoryName: string
  itemsSold: number
  total: number
  percentage: number
}

export interface ReportByProduct {
  productName: string
  categoryName: string
  measureName?: string | null
  itemsSold: number
  total: number
  avgUnitPrice: number
}

export interface ReportByTable {
  tableName: string
  ordersCount: number
  itemsSold: number
  total: number
}

export interface ReportByHour {
  hour: number
  ordersCount: number
  total: number
}
