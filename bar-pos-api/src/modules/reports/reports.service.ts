import { and, eq, gte, lte, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { categories, orderItems, orders, waiters } from '../../db/schema.js'

function parseRange(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null
  if (from > to) return null
  return { from, to }
}

const paidInRange = (restaurantId: number, from: string, to: string) => {
  const safeTz = sql.raw(`'${(process.env.REPORT_TZ ?? 'UTC').replace(/[^A-Za-z0-9/_+\-]/g, '')}'`)
  return and(
    eq(orders.restaurantId, restaurantId),
    eq(orders.status, 'paid'),
    sql`(${orders.closedAt} at time zone ${safeTz})::date >= ${from}::date`,
    sql`(${orders.closedAt} at time zone ${safeTz})::date <= ${to}::date`,
  )
}

export async function summary(restaurantId: number, from: string, to: string) {
  const range = parseRange(from, to)
  if (!range) return { error: 'invalid_range' as const }

  const [orderAgg] = await db
    .select({
      orderCount: sql<number>`count(*)::int`,
      totalRevenue: sql<number>`coalesce(sum(${orders.total}), 0)::float`,
      totalTips: sql<number>`coalesce(sum(${orders.tipAmount}), 0)::float`,
    })
    .from(orders)
    .where(paidInRange(restaurantId, range.from, range.to))

  const [itemAgg] = await db
    .select({
      itemCount: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(paidInRange(restaurantId, range.from, range.to))

  const orderCount = Number(orderAgg?.orderCount ?? 0)
  const totalRevenue = Number(orderAgg?.totalRevenue ?? 0)
  const totalTips = Number(orderAgg?.totalTips ?? 0)
  const itemCount = Number(itemAgg?.itemCount ?? 0)
  const averageTicket = orderCount > 0 ? Math.round((totalRevenue / orderCount) * 100) / 100 : 0

  return { from, to, orderCount, itemCount, totalRevenue, totalTips, averageTicket }
}

export async function byCategory(restaurantId: number, from: string, to: string) {
  const range = parseRange(from, to)
  if (!range) return { error: 'invalid_range' as const }

  const rows = await db
    .select({
      categoryName: sql<string>`coalesce(${orderItems.categoryName}, 'Sin categoría')`,
      itemsSold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      total: sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(paidInRange(restaurantId, range.from, range.to))
    .groupBy(
      sql`coalesce(${orderItems.categoryName}, 'Sin categoría')`,
    )

  const grand = rows.reduce((a, r) => a + r.total, 0)
  return rows.map((r) => ({
    categoryName: r.categoryName,
    itemsSold: Number(r.itemsSold),
    total: Number(r.total),
    percentage:
      grand > 0
        ? Math.round((Number(r.total) / grand) * 1000) / 10
        : 0,
  }))
}

export async function byProduct(
  restaurantId: number,
  from: string,
  to: string,
  categoryId?: number,
) {
  const range = parseRange(from, to)
  if (!range) return { error: 'invalid_range' as const }

  let filterCategoryName: string | null = null
  if (categoryId !== undefined) {
    const [c] = await db
      .select()
      .from(categories)
      .where(
        and(eq(categories.id, categoryId), eq(categories.restaurantId, restaurantId)),
      )
    if (!c) return { error: 'category_not_found' as const }
    filterCategoryName = c.name
  }

  const whereClause = filterCategoryName
    ? and(
        paidInRange(restaurantId, range.from, range.to),
        eq(orderItems.categoryName, filterCategoryName),
      )
    : paidInRange(restaurantId, range.from, range.to)

  const rows = await db
    .select({
      productName: orderItems.productName,
      categoryName: sql<string>`coalesce(${orderItems.categoryName}, 'Sin categoría')`,
      measureName: orderItems.measureName,
      unitPrice: orderItems.unitPrice,
      itemsSold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      total: sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(whereClause)
    .groupBy(
      orderItems.productName,
      sql`coalesce(${orderItems.categoryName}, 'Sin categoría')`,
      orderItems.measureName,
      orderItems.unitPrice,
    )
    .orderBy(orderItems.productName, orderItems.measureName)

  return rows.map((r) => ({
    productName: r.productName,
    categoryName: r.categoryName,
    measureName: r.measureName ?? null,
    itemsSold: Number(r.itemsSold),
    total: Number(r.total),
    avgUnitPrice: Number(r.unitPrice ?? 0),
  }))
}

export async function byTable(restaurantId: number, from: string, to: string) {
  const range = parseRange(from, to)
  if (!range) return { error: 'invalid_range' as const }

  const rows = await db
    .select({
      tableLabel: sql<string>`coalesce(${orders.tableName}, 'Sin mesa')`,
      ordersCount: sql<number>`count(distinct ${orders.id})::int`,
      itemsSold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      total: sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
    })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(paidInRange(restaurantId, range.from, range.to))
    .groupBy(
      sql`coalesce(${orders.tableName}, 'Sin mesa')`,
    )

  return rows.map((r) => ({
    tableName: r.tableLabel,
    ordersCount: Number(r.ordersCount),
    itemsSold: Number(r.itemsSold),
    total: Number(r.total),
  }))
}

export async function byHour(restaurantId: number, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'invalid_date' as const }
  const safeTz = sql.raw(`'${(process.env.REPORT_TZ ?? 'UTC').replace(/[^A-Za-z0-9/_+\-]/g, '')}'`)
  const hourExpr = sql<number>`extract(hour from ${orders.closedAt} at time zone ${safeTz})::int`

  const rows = await db
    .select({
      hour: hourExpr,
      ordersCount: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${orders.total}), 0)::float`,
    })
    .from(orders)
    .where(
      and(
        eq(orders.restaurantId, restaurantId),
        eq(orders.status, 'paid'),
        sql`(${orders.closedAt} at time zone ${safeTz})::date = ${date}::date`,
      ),
    )
    .groupBy(hourExpr)
    .orderBy(hourExpr)

  const map = new Map<number, { hour: number; ordersCount: number; total: number }>()
  for (let h = 0; h < 24; h++) {
    map.set(h, { hour: h, ordersCount: 0, total: 0 })
  }
  for (const r of rows) {
    map.set(Number(r.hour), {
      hour: Number(r.hour),
      ordersCount: Number(r.ordersCount),
      total: Number(r.total),
    })
  }
  return [...map.values()]
}

export async function byWaiter(restaurantId: number, from: string, to: string) {
  const range = parseRange(from, to)
  if (!range) return { error: 'invalid_range' as const }

  const rows = await db
    .select({
      waiterId: orders.waiterId,
      waiterName: sql<string>`coalesce(${waiters.name}, 'Sin mesero')`,
      ordersCount: sql<number>`count(distinct ${orders.id})::int`,
      itemsSold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      total: sql<number>`coalesce(sum(${orders.total}), 0)::float`,
      totalTips: sql<number>`coalesce(sum(${orders.tipAmount}), 0)::float`,
    })
    .from(orders)
    .leftJoin(waiters, eq(orders.waiterId, waiters.id))
    .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(paidInRange(restaurantId, range.from, range.to))
    .groupBy(orders.waiterId, waiters.name)
    .orderBy(sql`coalesce(sum(${orders.total}), 0) desc`)

  return rows.map((r) => ({
    waiterId: r.waiterId ?? null,
    waiterName: r.waiterName,
    ordersCount: Number(r.ordersCount),
    itemsSold: Number(r.itemsSold),
    total: Number(r.total),
    totalTips: Number(r.totalTips),
  }))
}

export async function byPaymentMethod(restaurantId: number, from: string, to: string) {
  const range = parseRange(from, to)
  if (!range) return { error: 'invalid_range' as const }

  const rows = await db
    .select({
      method: sql<string>`coalesce(${orders.paymentMethod}, 'otro')`,
      ordersCount: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${orders.total}), 0)::float`,
      totalTips: sql<number>`coalesce(sum(${orders.tipAmount}), 0)::float`,
    })
    .from(orders)
    .where(paidInRange(restaurantId, range.from, range.to))
    .groupBy(sql`coalesce(${orders.paymentMethod}, 'otro')`)
    .orderBy(sql`coalesce(sum(${orders.total}), 0) desc`)

  return rows.map((r) => ({
    method: r.method,
    ordersCount: Number(r.ordersCount),
    total: Number(r.total),
    totalTips: Number(r.totalTips),
  }))
}
