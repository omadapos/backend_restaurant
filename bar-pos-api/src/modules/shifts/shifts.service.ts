import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { shifts, orders, orderItems } from '../../db/schema.js'
import { roundForCurrency } from '../../lib/currency.js'

export async function getCurrentShift(restaurantId: number) {
  const [shift] = await db
    .select()
    .from(shifts)
    .where(and(eq(shifts.restaurantId, restaurantId), eq(shifts.status, 'open')))
    .limit(1)
  return shift ?? null
}

export async function openShift(
  restaurantId: number,
  openedById: number,
  openedByName: string,
  openingCash: number,
) {
  const existing = await getCurrentShift(restaurantId)
  if (existing) return { error: 'shift_already_open' as const }

  const [shift] = await db
    .insert(shifts)
    .values({ restaurantId, openedById, openedByName, openingCash, status: 'open' })
    .returning()
  return { shift: shift! }
}

export async function closeShift(
  restaurantId: number,
  closedById: number,
  closedByName: string,
  closingCash: number,
  notes?: string,
  currency = 'COP',
) {
  const current = await getCurrentShift(restaurantId)
  if (!current) return { error: 'no_open_shift' as const }

  // Solo bloquear cierre si hay cuentas realmente cobrables: abierta, total > 0,
  // y ligadas al turno actual (las órdenes en mesa con total 0 son carcas vacías).
  const openRows = await db
    .select({
      id: orders.id,
      tableId: orders.tableId,
      tableName: orders.tableName,
      total: orders.total,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(
      and(
        eq(orders.restaurantId, restaurantId),
        eq(orders.status, 'open'),
        eq(orders.shiftId, current.id),
        gt(orders.total, 0),
      ),
    )
    .orderBy(asc(orders.id))
  if (openRows.length > 0) {
    return {
      error: 'open_orders' as const,
      openOrders: openRows.map((r) => ({
        id: r.id,
        tableId: r.tableId,
        tableName: r.tableName,
        total: Number(r.total ?? 0),
        createdAt: r.createdAt ? (r.createdAt as Date).toISOString() : null,
      })),
    }
  }

  await db
    .update(shifts)
    .set({ status: 'closed', closedById, closedByName, closedAt: new Date(), closingCash, notes: notes ?? null })
    .where(eq(shifts.id, current.id))

  const summary = await getShiftSummary(restaurantId, current.id, currency)
  return { summary: summary! }
}

export async function getShiftSummary(restaurantId: number, shiftId: number, currency = 'COP') {
  const [shift] = await db
    .select()
    .from(shifts)
    .where(and(eq(shifts.id, shiftId), eq(shifts.restaurantId, restaurantId)))
    .limit(1)
  if (!shift) return null

  const paidOrders = and(
    eq(orders.restaurantId, restaurantId),
    eq(orders.shiftId, shiftId),
    eq(orders.status, 'paid'),
  )

  const [orderAgg] = await db
    .select({
      orderCount: sql<number>`count(*)::int`,
      subtotal:   sql<number>`coalesce(sum(${orders.subtotal}), 0)::float`,
      tax:        sql<number>`coalesce(sum(${orders.tax}), 0)::float`,
      totalSales: sql<number>`coalesce(sum(${orders.total}), 0)::float`,
      cashSales:  sql<number>`coalesce(sum(case when ${orders.paymentMethod} = 'cash' then ${orders.total} else 0 end), 0)::float`,
      cardSales:  sql<number>`coalesce(sum(case when ${orders.paymentMethod} = 'card' then ${orders.total} else 0 end), 0)::float`,
      tips:       sql<number>`coalesce(sum(${orders.tipAmount}), 0)::float`,
    })
    .from(orders)
    .where(paidOrders)

  const [itemAgg] = await db
    .select({
      itemCount: sql<number>`coalesce(sum(case when ${orderItems.status} != 'voided' then ${orderItems.quantity} else 0 end), 0)::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(paidOrders)

  const byCategoryRows = await db
    .select({
      categoryName: sql<string>`coalesce(${orderItems.categoryName}, 'Sin categoría')`,
      quantity:     sql<number>`coalesce(sum(case when ${orderItems.status} != 'voided' then ${orderItems.quantity} else 0 end), 0)::int`,
      grossTotal:   sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
      netTotal:     sql<number>`coalesce(sum(case when ${orderItems.status} != 'voided' and ${orderItems.compType} is null then ${orderItems.subtotal} else 0 end), 0)::float`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(paidOrders)
    .groupBy(sql`coalesce(${orderItems.categoryName}, 'Sin categoría')`)
    .orderBy(sql`coalesce(sum(case when ${orderItems.status} != 'voided' and ${orderItems.compType} is null then ${orderItems.subtotal} else 0 end), 0) desc`)

  const byProductRows = await db
    .select({
      productId:    orderItems.productId,
      productName:  orderItems.productName,
      categoryName: sql<string>`coalesce(${orderItems.categoryName}, 'Sin categoría')`,
      measureName:  orderItems.measureName,
      unitPrice:    orderItems.unitPrice,
      quantity:     sql<number>`coalesce(sum(case when ${orderItems.status} != 'voided' then ${orderItems.quantity} else 0 end), 0)::int`,
      grossTotal:   sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
      netTotal:     sql<number>`coalesce(sum(case when ${orderItems.status} != 'voided' and ${orderItems.compType} is null then ${orderItems.subtotal} else 0 end), 0)::float`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(paidOrders)
    .groupBy(orderItems.productId, orderItems.productName, orderItems.categoryName, orderItems.measureName, orderItems.unitPrice)
    .orderBy(sql`sum(case when ${orderItems.status} != 'voided' then ${orderItems.quantity} else 0 end) desc`)

  const voidedRows = await db
    .select({
      productName: orderItems.productName,
      measureName: orderItems.measureName,
      quantity:    sql<number>`sum(${orderItems.quantity})::int`,
      amount:      sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
      reason:      orderItems.voidReason,
      approvedBy:  orderItems.voidedBy,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(paidOrders, eq(orderItems.status, 'voided')))
    .groupBy(orderItems.productName, orderItems.measureName, orderItems.voidReason, orderItems.voidedBy)

  const compedRows = await db
    .select({
      productName: orderItems.productName,
      quantity:    sql<number>`sum(${orderItems.quantity})::int`,
      amount:      sql<number>`coalesce(sum(${orderItems.subtotal}), 0)::float`,
      compType:    orderItems.compType,
      approvedBy:  orderItems.compedBy,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(paidOrders, isNotNull(orderItems.compType)))
    .groupBy(orderItems.productName, orderItems.compType, orderItems.compedBy)

  const round = (n: number) => roundForCurrency(n, currency)

  const orderCount  = Number(orderAgg?.orderCount ?? 0)
  const subtotal    = round(Number(orderAgg?.subtotal ?? 0))
  const tax         = round(Number(orderAgg?.tax ?? 0))
  const tips        = round(Number(orderAgg?.tips ?? 0))
  const totalSales  = round(Number(orderAgg?.totalSales ?? 0))
  const cashSales   = round(Number(orderAgg?.cashSales ?? 0))
  const cardSales   = round(Number(orderAgg?.cardSales ?? 0))
  const itemCount   = Number(itemAgg?.itemCount ?? 0)
  const openingCash = Number(shift.openingCash ?? 0)
  const closingCash = shift.closingCash != null ? Number(shift.closingCash) : null
  const expectedCash    = round(openingCash + cashSales)
  const cashDifference  = closingCash != null ? round(closingCash - expectedCash) : null

  return {
    shift: {
      id:          shift.id,
      openedAt:    shift.openedAt,
      closedAt:    shift.closedAt,
      openedBy:    shift.openedByName,
      closedBy:    shift.closedByName ?? null,
      openingCash,
      closingCash,
      notes:       shift.notes ?? null,
    },
    totals: {
      orderCount,
      itemCount,
      subtotal,
      tax,
      tips,
      totalSales,
      cashSales,
      cardSales,
      expectedCash,
      cashDifference,
    },
    byCategory: byCategoryRows.map(r => ({
      categoryId:   null as number | null,
      categoryName: r.categoryName,
      quantity:     Number(r.quantity),
      grossTotal:   round(Number(r.grossTotal)),
      netTotal:     round(Number(r.netTotal)),
    })),
    byProduct: byProductRows.map(r => ({
      productId:    r.productId ?? null,
      productName:  r.productName,
      categoryName: r.categoryName,
      measureName:  r.measureName ?? null,
      unitPrice:    round(Number(r.unitPrice ?? 0)),
      quantity:     Number(r.quantity),
      grossTotal:   round(Number(r.grossTotal)),
      netTotal:     round(Number(r.netTotal)),
    })),
    adjustments: {
      voidedItems: voidedRows.map(r => ({
        productName: r.productName,
        measureName: r.measureName ?? null,
        quantity:    Number(r.quantity),
        amount:      round(Number(r.amount)),
        reason:      r.reason ?? null,
        approvedBy:  r.approvedBy ?? null,
      })),
      compedItems: compedRows.map(r => ({
        productName: r.productName,
        quantity:    Number(r.quantity),
        amount:      round(Number(r.amount)),
        compType:    r.compType ?? null,
        approvedBy:  r.approvedBy ?? null,
      })),
    },
  }
}
