import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  categories,
  orderItems,
  orders,
  products,
  tables,
} from '../../db/schema.js'
import * as measuresSvc from '../measures/measures.service.js'
import { getCurrentShift } from '../shifts/shifts.service.js'

function toIso(d: Date | null | undefined): string | null {
  if (!d) return null
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString()
}

/** Recalcula subtotal/tax/total de la orden excluyendo ítems voided y comped. */
export async function recalcOrderTotals(restaurantId: number, orderId: number) {
  const [ord] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!ord) return

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))

  const chargeableSubtotal = items
    .filter((i) => i.status !== 'voided' && !i.compType)
    .reduce((acc, i) => acc + i.subtotal, 0)

  const taxRate = Number(process.env.TAX_RATE ?? 0) / 100
  const tax = Math.round(chargeableSubtotal * taxRate * 100) / 100
  await db
    .update(orders)
    .set({ subtotal: chargeableSubtotal, tax, total: chargeableSubtotal + tax })
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
}


function mapItem(i: typeof orderItems.$inferSelect) {
  return {
    id: i.id,
    productId: i.productId,
    productName: i.productName,
    categoryName: i.categoryName,
    measureName: i.measureName,
    unitPrice: i.unitPrice,
    quantity: i.quantity,
    subtotal: i.subtotal,
    status: i.status ?? 'pending',
    sentAt: toIso(i.sentAt as Date | null),
    sentBy: i.sentBy ?? null,
    voidedAt: toIso(i.voidedAt as Date | null),
    voidedBy: i.voidedBy ?? null,
    voidReason: i.voidReason ?? null,
    compType: i.compType ?? null,
    compedAt: toIso(i.compedAt as Date | null),
    compedBy: i.compedBy ?? null,
    approvalRequestId: i.approvalRequestId ?? null,
  }
}

export async function listOpenOrdersWithItems(
  restaurantId: number,
  opts: { limit?: number; offset?: number } = {},
) {
  const where = and(eq(orders.restaurantId, restaurantId), eq(orders.status, 'open'))

  const [{ total }] = await db.select({ total: count() }).from(orders).where(where)

  const q = db.select().from(orders).where(where).orderBy(asc(orders.createdAt), asc(orders.id))
  if (opts.limit !== undefined) q.limit(opts.limit).offset(opts.offset ?? 0)
  const openOrders = await q

  const orderIds = openOrders.map((o) => o.id)
  if (orderIds.length === 0) return { items: [], total: Number(total) }

  const allItems = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))
    .orderBy(asc(orderItems.id))

  const byOrder = new Map<number, typeof allItems>()
  for (const it of allItems) {
    const oid = it.orderId
    if (oid == null) continue
    const list = byOrder.get(oid) ?? []
    list.push(it)
    byOrder.set(oid, list)
  }

  const mapped = openOrders.map((o) => {
    const oitems = byOrder.get(o.id) ?? []
    return {
      id: o.id,
      tableId: o.tableId,
      tableName: o.tableName,
      waiterId: o.waiterId ?? null,
      status: o.status,
      paymentMethod: o.paymentMethod,
      notes: o.notes ?? null,
      subtotal: o.subtotal,
      tax: o.tax,
      total: o.total,
      tipAmount: o.tipAmount ?? 0,
      itemCount: oitems.filter((i) => i.status !== 'voided' && !i.compType).length,
      createdAt: toIso(o.createdAt as Date),
      closedAt: toIso(o.closedAt as Date | null),
      items: oitems.map(mapItem),
    }
  })
  return { items: mapped, total: Number(total) }
}

export async function getOpenOrderForTable(restaurantId: number, tableId: number) {
  const [order] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.restaurantId, restaurantId),
        eq(orders.tableId, tableId),
        eq(orders.status, 'open'),
      ),
    )
    .limit(1)
  if (!order) return null
  return getOrderWithItems(restaurantId, order.id)
}

export async function getOrderWithItems(restaurantId: number, orderId: number) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return null

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id))

  return {
    id: order.id,
    tableId: order.tableId,
    tableName: order.tableName,
    waiterId: order.waiterId ?? null,
    status: order.status,
    paymentMethod: order.paymentMethod,
    notes: order.notes ?? null,
    subtotal: order.subtotal,
    tax: order.tax,
    total: order.total,
    tipAmount: order.tipAmount ?? 0,
    itemCount: items.filter((i) => i.status !== 'voided' && !i.compType).length,
    createdAt: toIso(order.createdAt as Date),
    closedAt: toIso(order.closedAt as Date | null),
    items: items.map(mapItem),
  }
}

export async function createOrder(
  restaurantId: number,
  input: {
    tableId?: number | null
    tableName?: string | null
    waiterId?: number | null
  },
) {
  const tableId: number | null = input.tableId ?? null
  const waiterId: number | null = input.waiterId ?? null

  const shift = await getCurrentShift(restaurantId)
  if (!shift) return { error: 'no_open_shift' as const }
  const shiftId = shift.id

  if (tableId != null) {
    const txResult = await db.transaction(async (tx) => {
      const [t] = await tx
        .select()
        .from(tables)
        .where(and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)))
      if (!t) return { error: 'table_not_found' as const }

      const [existing] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.restaurantId, restaurantId), eq(orders.tableId, tableId), eq(orders.status, 'open')))
        .limit(1)
      if (existing) return { error: 'table_has_open_order' as const }

      const [row] = await tx
        .insert(orders)
        .values({ restaurantId, tableId, tableName: t.name, waiterId, shiftId, status: 'open', subtotal: 0, tax: 0, total: 0 })
        .returning()

      await tx.update(tables)
        .set({ status: 'occupied' })
        .where(and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)))

      return { newOrderId: row!.id }
    })

    if ('error' in txResult) return { error: txResult.error as 'table_not_found' | 'table_has_open_order' }
    return { order: await getOrderWithItems(restaurantId, txResult.newOrderId) }
  }

  const tableName = input.tableName?.trim() || 'Ticket Directo'
  const [row] = await db
    .insert(orders)
    .values({ restaurantId, tableId: null, tableName, waiterId, shiftId, status: 'open', subtotal: 0, tax: 0, total: 0 })
    .returning()

  return { order: await getOrderWithItems(restaurantId, row!.id) }
}

export async function addOrderItem(
  restaurantId: number,
  orderId: number,
  input: { productId: number; measureName?: string | null; quantity?: number },
) {
  const qty = input.quantity ?? 1
  if (qty < 1) return { error: 'invalid_quantity' as const }

  const row = await db
    .select({ product: products, category: categories })
    .from(products)
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.id, input.productId), eq(products.restaurantId, restaurantId)))
    .limit(1)
    .then((r) => r[0])

  if (!row?.product) return { error: 'product_not_found' as const }

  const isBottle = Boolean(row.category?.isBottleCategory)
  let unitPrice: number
  let measureName: string | null = null

  if (isBottle) {
    const mname = input.measureName?.trim()
    if (!mname) return { error: 'measure_required' as const }
    const m = await measuresSvc.findMeasureForProduct(restaurantId, input.productId, mname)
    if (!m) return { error: 'measure_not_found' as const }
    unitPrice = m.price
    measureName = m.measureName
  } else {
    unitPrice = row.product.price
  }

  const txResult = await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
    if (!order) return { error: 'order_not_found' as const }
    if (order.status !== 'open') return { error: 'order_not_open' as const }

    const measureCondition = measureName === null
      ? isNull(orderItems.measureName)
      : eq(orderItems.measureName, measureName)

    const [existing] = await tx
      .select()
      .from(orderItems)
      .where(
        and(
          eq(orderItems.orderId, orderId),
          eq(orderItems.productId, input.productId),
          measureCondition,
          eq(orderItems.unitPrice, unitPrice),
          eq(orderItems.status, 'pending'),
          isNull(orderItems.compType),
        ),
      )
      .limit(1)

    let item: typeof orderItems.$inferSelect

    if (existing) {
      const newQty = existing.quantity! + qty
      const [updated] = await tx
        .update(orderItems)
        .set({ quantity: newQty, subtotal: unitPrice * newQty })
        .where(eq(orderItems.id, existing.id))
        .returning()
      item = updated
    } else {
      const [inserted] = await tx
        .insert(orderItems)
        .values({
          orderId,
          productId: input.productId,
          productName: row.product.name,
          categoryName: row.category?.name ?? null,
          measureName,
          unitPrice,
          quantity: qty,
          subtotal: unitPrice * qty,
          status: 'pending',
        })
        .returning()
      item = inserted
    }

    return { item }
  })

  if ('error' in txResult) return { error: txResult.error as 'order_not_found' | 'order_not_open' }

  await recalcOrderTotals(restaurantId, orderId)
  const full = await getOrderWithItems(restaurantId, orderId)
  return { item: txResult.item, order: full }
}

export async function updateOrderItemQuantity(
  restaurantId: number,
  orderId: number,
  itemId: number,
  quantity: number,
) {
  if (quantity < 1) return { error: 'invalid_quantity' as const }

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return { error: 'order_not_found' as const }
  if (order.status !== 'open') return { error: 'order_not_open' as const }

  const [item] = await db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, orderId)))
    .limit(1)
  if (!item) return { error: 'item_not_found' as const }
  if (item.status !== 'pending') return { error: 'item_sent' as const }

  const subtotal = item.unitPrice * quantity
  await db
    .update(orderItems)
    .set({ quantity, subtotal })
    .where(eq(orderItems.id, itemId))

  await recalcOrderTotals(restaurantId, orderId)
  const full = await getOrderWithItems(restaurantId, orderId)
  return { order: full }
}

export async function removeOrderItem(
  restaurantId: number,
  orderId: number,
  itemId: number,
  voidedBy: string,
  voidReason?: string,
) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return { error: 'order_not_found' as const }
  if (order.status !== 'open') return { error: 'order_not_open' as const }

  const [item] = await db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, orderId)))
    .limit(1)
  if (!item) return { error: 'item_not_found' as const }
  if (item.status === 'voided') return { error: 'item_already_voided' as const }

  await db
    .update(orderItems)
    .set({
      status: 'voided',
      voidedAt: new Date(),
      voidedBy,
      voidReason: voidReason?.trim() || 'Anulado desde POS',
    })
    .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, orderId)))

  await recalcOrderTotals(restaurantId, orderId)
  const full = await getOrderWithItems(restaurantId, orderId)
  return { order: full }
}

const STATION_NAMES: Record<string, string> = {
  bar: 'Barra',
  kitchen: 'Cocina',
}

export async function sendOrderItems(
  restaurantId: number,
  orderId: number,
  sentBy: string,
) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return { error: 'order_not_found' as const }
  if (order.status !== 'open') return { error: 'order_not_open' as const }

  const now = new Date()
  const updated = await db
    .update(orderItems)
    .set({ status: 'sent', sentAt: now, sentBy })
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, 'pending')))
    .returning()

  if (updated.length === 0) return { error: 'no_pending_items' as const }

  // Fetch sent items with their category's print_station
  const sentIds = updated.map((i) => i.id)
  const itemsWithStation = await db
    .select({
      id: orderItems.id,
      productName: orderItems.productName,
      quantity: orderItems.quantity,
      measureName: orderItems.measureName,
      printStation: categories.printStation,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(inArray(orderItems.id, sentIds))

  // Group by station, exclude 'none'
  const byStation = new Map<string, typeof itemsWithStation>()
  for (const item of itemsWithStation) {
    const station = item.printStation ?? 'bar'
    if (station === 'none') continue
    const list = byStation.get(station) ?? []
    list.push(item)
    byStation.set(station, list)
  }

  const printJobs = Array.from(byStation.entries()).map(([station, items]) => ({
    station,
    stationName: STATION_NAMES[station] ?? station,
    items: items.map((i) => ({
      orderItemId: i.id,
      productName: i.productName,
      quantity: i.quantity ?? 1,
      measureName: i.measureName ?? null,
      notes: null as string | null,
    })),
  }))

  return { order: await getOrderWithItems(restaurantId, orderId), printJobs }
}

export async function payOrder(
  restaurantId: number,
  orderId: number,
  paymentMethod: 'cash' | 'card',
  tipAmount = 0,
) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return { error: 'order_not_found' as const }
  if (order.status !== 'open') return { error: 'order_not_open' as const }

  await recalcOrderTotals(restaurantId, orderId)

  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({ status: 'paid', paymentMethod, tipAmount, closedAt: new Date() })
      .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))

    if (order.tableId != null) {
      // Desactivar la mesa automáticamente al cobrar — sin requerir permisos de gestión de mesas.
      await tx
        .update(tables)
        .set({ status: 'dirty', active: false })
        .where(and(eq(tables.id, order.tableId), eq(tables.restaurantId, restaurantId)))
    }
  })

  return { order: await getOrderWithItems(restaurantId, orderId) }
}

export async function cancelOrder(restaurantId: number, orderId: number) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return { error: 'order_not_found' as const }
  if (order.status !== 'open') return { error: 'order_not_open' as const }

  // Bloquear cancelación si hay ítems enviados a cocina/barra que no fueron anulados.
  // Requiere aprobación (void_item) antes de poder cancelar la orden.
  const [sentItem] = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, 'sent')))
    .limit(1)
  if (sentItem) return { error: 'has_sent_items' as const }

  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({ status: 'cancelled', closedAt: new Date() })
      .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))

    if (order.tableId != null) {
      await tx
        .update(tables)
        .set({ status: 'available', active: false })
        .where(and(eq(tables.id, order.tableId), eq(tables.restaurantId, restaurantId)))
    }
  })

  return { order: await getOrderWithItems(restaurantId, orderId) }
}

export async function moveOrderItems(
  restaurantId: number,
  sourceOrderId: number,
  itemsToMove: Array<{ orderItemId: number; quantity: number }>,
  targetTableId: number,
) {
  if (itemsToMove.length === 0) return { error: 'no_items' as const }

  const txResult = await db.transaction(async (tx) => {
    const [sourceOrder] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, sourceOrderId), eq(orders.restaurantId, restaurantId)))
      .limit(1)
    if (!sourceOrder) return { error: 'source_order_not_found' as const }
    if (sourceOrder.status !== 'open') return { error: 'source_order_not_open' as const }

    const [targetTable] = await tx
      .select()
      .from(tables)
      .where(and(eq(tables.id, targetTableId), eq(tables.restaurantId, restaurantId)))
      .limit(1)
    if (!targetTable) return { error: 'target_table_not_found' as const }
    if (sourceOrder.tableId === targetTableId) return { error: 'same_table' as const }

    let [targetOrder] = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          eq(orders.tableId, targetTableId),
          eq(orders.status, 'open'),
        ),
      )
      .limit(1)

    if (!targetOrder) {
      const [newOrder] = await tx
        .insert(orders)
        .values({
          restaurantId,
          tableId: targetTableId,
          tableName: targetTable.name,
          shiftId: sourceOrder.shiftId ?? null,
          status: 'open',
          subtotal: 0,
          tax: 0,
          total: 0,
        })
        .returning()
      targetOrder = newOrder!
      await tx
        .update(tables)
        .set({ status: 'occupied' })
        .where(and(eq(tables.id, targetTableId), eq(tables.restaurantId, restaurantId)))
    }

    const targetOrderId = targetOrder.id

    for (const { orderItemId, quantity } of itemsToMove) {
      if (quantity <= 0) return { error: 'invalid_quantity' as const }

      const [item] = await tx
        .select()
        .from(orderItems)
        .where(and(eq(orderItems.id, orderItemId), eq(orderItems.orderId, sourceOrderId)))
        .limit(1)
      if (!item) return { error: 'item_not_found' as const }
      const itemQty = item.quantity ?? 1
      if (quantity > itemQty) return { error: 'quantity_exceeds' as const }

      if (quantity === itemQty) {
        await tx.update(orderItems).set({ orderId: targetOrderId }).where(eq(orderItems.id, orderItemId))
      } else {
        await tx
          .update(orderItems)
          .set({ quantity: itemQty - quantity, subtotal: item.unitPrice * (itemQty - quantity) })
          .where(eq(orderItems.id, orderItemId))
        await tx.insert(orderItems).values({
          orderId: targetOrderId,
          productId: item.productId,
          productName: item.productName,
          categoryName: item.categoryName,
          measureName: item.measureName,
          unitPrice: item.unitPrice,
          quantity,
          subtotal: item.unitPrice * quantity,
          status: item.status ?? 'pending',
        })
      }
    }

    const [{ remaining }] = await tx
      .select({ remaining: count() })
      .from(orderItems)
      .where(eq(orderItems.orderId, sourceOrderId))

    const sourceEmpty = Number(remaining) === 0
    if (sourceEmpty) {
      await tx
        .update(orders)
        .set({ status: 'cancelled', closedAt: new Date() })
        .where(eq(orders.id, sourceOrderId))
      if (sourceOrder.tableId != null) {
        await tx
          .update(tables)
          .set({ status: 'available', active: false })
          .where(and(eq(tables.id, sourceOrder.tableId), eq(tables.restaurantId, restaurantId)))
      }
    }

    return { targetOrderId, sourceEmpty }
  })

  if ('error' in txResult) return { error: txResult.error }

  if (!txResult.sourceEmpty) await recalcOrderTotals(restaurantId, sourceOrderId)
  await recalcOrderTotals(restaurantId, txResult.targetOrderId)

  const [sourceResult, targetResult] = await Promise.all([
    txResult.sourceEmpty ? Promise.resolve(null) : getOrderWithItems(restaurantId, sourceOrderId),
    getOrderWithItems(restaurantId, txResult.targetOrderId),
  ])

  return { sourceOrder: sourceResult, targetOrder: targetResult }
}

export async function mergeOrders(
  restaurantId: number,
  sourceOrderId: number,
  targetTableId: number,
) {
  const txResult = await db.transaction(async (tx) => {
    const [sourceOrder] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, sourceOrderId), eq(orders.restaurantId, restaurantId)))
      .limit(1)
    if (!sourceOrder) return { error: 'source_order_not_found' as const }
    if (sourceOrder.status !== 'open') return { error: 'source_order_not_open' as const }

    const [targetTable] = await tx
      .select()
      .from(tables)
      .where(and(eq(tables.id, targetTableId), eq(tables.restaurantId, restaurantId)))
      .limit(1)
    if (!targetTable) return { error: 'target_table_not_found' as const }
    if (sourceOrder.tableId === targetTableId) return { error: 'same_table' as const }

    let [targetOrder] = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          eq(orders.tableId, targetTableId),
          eq(orders.status, 'open'),
        ),
      )
      .limit(1)

    if (!targetOrder) {
      const [newOrder] = await tx
        .insert(orders)
        .values({
          restaurantId,
          tableId: targetTableId,
          tableName: targetTable.name,
          shiftId: sourceOrder.shiftId ?? null,
          status: 'open',
          subtotal: 0,
          tax: 0,
          total: 0,
        })
        .returning()
      targetOrder = newOrder!
      await tx
        .update(tables)
        .set({ status: 'occupied' })
        .where(and(eq(tables.id, targetTableId), eq(tables.restaurantId, restaurantId)))
    }

    const targetOrderId = targetOrder.id

    await tx.update(orderItems).set({ orderId: targetOrderId }).where(eq(orderItems.orderId, sourceOrderId))

    await tx
      .update(orders)
      .set({ status: 'cancelled', closedAt: new Date() })
      .where(eq(orders.id, sourceOrderId))

    if (sourceOrder.tableId != null) {
      await tx
        .update(tables)
        .set({ status: 'available', active: false })
        .where(and(eq(tables.id, sourceOrder.tableId), eq(tables.restaurantId, restaurantId)))
    }

    return { targetOrderId }
  })

  if ('error' in txResult) return { error: txResult.error }

  await recalcOrderTotals(restaurantId, txResult.targetOrderId)
  const targetOrder = await getOrderWithItems(restaurantId, txResult.targetOrderId)
  return { targetOrder }
}

const NOTES_MAX_LEN = 2000

export async function updateOrderNotes(
  restaurantId: number,
  orderId: number,
  notes: string,
) {
  const trimmed = notes.trim()
  const stored = trimmed.length === 0 ? null : trimmed

  if (stored != null && stored.length > NOTES_MAX_LEN) {
    return { error: 'notes_too_long' as const }
  }

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
  if (!order) return { error: 'order_not_found' as const }
  if (order.status !== 'open') {
    return { error: 'order_not_open' as const }
  }

  await db
    .update(orders)
    .set({ notes: stored })
    .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))

  const full = await getOrderWithItems(restaurantId, orderId)
  return { order: full! }
}
