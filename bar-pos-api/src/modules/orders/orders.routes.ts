import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok, okPaginated } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './orders.service.js'

const createOrderBody = z.object({
  tableId: z.coerce.number().int().positive().nullable().optional(),
  tableName: z.string().min(1).nullable().optional(),
})

const addItemBody = z.object({
  productId: z.coerce.number().int().positive(),
  measureName: z.string().min(1).nullable().optional(),
  quantity: z.coerce.number().int().positive().optional(),
})

const patchItemBody = z.object({
  quantity: z.coerce.number().int().positive(),
})

const deleteItemBody = z.object({
  voidReason: z.string().max(200).optional(),
})

const payBody = z.object({
  paymentMethod: z.enum(['cash', 'card']),
  tipAmount: z.coerce.number().nonnegative().optional(),
})

const moveItemsBody = z.object({
  targetTableId: z.coerce.number().int().positive(),
  items: z
    .array(
      z.object({
        orderItemId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive(),
      }),
    )
    .min(1)
    .max(50),
})

const mergeBody = z.object({
  targetTableId: z.coerce.number().int().positive(),
})

const NOTES_MAX_LEN = 2000
const patchOrderNotesBody = z.object({
  notes: z.string().max(
    NOTES_MAX_LEN,
    `La nota no puede superar ${NOTES_MAX_LEN} caracteres`,
  ),
})

const ordersRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.get<{ Querystring: { limit?: string; offset?: string } }>('/open', async (req, reply) => {
    const limit = req.query.limit ? Math.min(Number(req.query.limit), 200) : undefined
    const offset = req.query.offset ? Number(req.query.offset) : 0
    const result = await svc.listOpenOrdersWithItems(restaurantIdFromRequest(req), { limit, offset })
    return okPaginated(reply, result.items, result.total, limit ?? result.total, offset)
  })

  app.get<{ Params: { tableId: string } }>(
    '/table/:tableId',
    async (req, reply) => {
      const tableId = Number(req.params.tableId)
      if (!Number.isInteger(tableId)) {
        return fail(reply, 'Invalid tableId', 400)
      }
      const data = await svc.getOpenOrderForTable(
        restaurantIdFromRequest(req),
        tableId,
      )
      if (!data) return fail(reply, 'No open order for this table', 404)
      return ok(reply, data)
    },
  )

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) {
      return fail(reply, 'Invalid id', 400)
    }
    const data = await svc.getOrderWithItems(restaurantIdFromRequest(req), id)
    if (!data) return fail(reply, 'Order not found', 404)
    return ok(reply, data)
  })

  app.patch<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) {
      return fail(reply, 'Invalid id', 400)
    }
    const parsed = patchOrderNotesBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(
        reply,
        parsed.error.issues[0]?.message ?? 'Body inválido',
        400,
      )
    }
    const result = await svc.updateOrderNotes(
      restaurantIdFromRequest(req),
      id,
      parsed.data.notes,
    )
    if ('error' in result) {
      const e = result.error
      if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
      if (e === 'order_not_open') {
        return fail(
          reply,
          'Solo se pueden editar notas en órdenes abiertas',
          409,
          'CONFLICT',
        )
      }
      if (e === 'notes_too_long') {
        return fail(
          reply,
          `La nota no puede superar ${NOTES_MAX_LEN} caracteres`,
          400,
          'VALIDATION_ERROR',
        )
      }
    }
    return ok(reply, result.order)
  })

  app.post('/', async (req, reply) => {
    const parsed = createOrderBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const u = req.user as import('../../lib/tenant.js').JwtUserPayload
    const waiterId = u?.role === 'waiter' ? u.id : null
    const result = await svc.createOrder(
      restaurantIdFromRequest(req),
      { ...parsed.data, waiterId },
    )
    if ('error' in result && result.error === 'table_not_found') {
      return fail(reply, 'Table not found', 404)
    }
    if ('error' in result && result.error === 'table_has_open_order') {
      return fail(reply, 'Table already has an open order', 409, 'CONFLICT')
    }
    return ok(reply, result.order, 201)
  })

  app.post<{ Params: { id: string } }>('/:id/items', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) {
      return fail(reply, 'Invalid id', 400)
    }
    const parsed = addItemBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const result = await svc.addOrderItem(
      restaurantIdFromRequest(req),
      id,
      parsed.data,
    )
    if ('error' in result) {
      const e = result.error
      if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
      if (e === 'order_not_open') {
        return fail(reply, 'Order is not open', 409, 'CONFLICT')
      }
      if (e === 'product_not_found') {
        return fail(reply, 'Product not found', 404)
      }
      if (e === 'measure_required') {
        return fail(
          reply,
          'measureName is required for bottle products',
          400,
          'VALIDATION_ERROR',
        )
      }
      if (e === 'measure_not_found') {
        return fail(reply, 'Measure not found for this product', 404)
      }
      if (e === 'invalid_quantity') {
        return fail(reply, 'Invalid quantity', 400)
      }
    }
    return ok(reply, { item: result.item, order: result.order }, 201)
  })

  app.patch<{ Params: { id: string; itemId: string } }>(
    '/:id/items/:itemId',
    async (req, reply) => {
      const id = Number(req.params.id)
      const itemId = Number(req.params.itemId)
      if (!Number.isInteger(id) || !Number.isInteger(itemId)) {
        return fail(reply, 'Invalid id', 400)
      }
      const parsed = patchItemBody.safeParse(req.body)
      if (!parsed.success) {
        return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
      }
      const result = await svc.updateOrderItemQuantity(
        restaurantIdFromRequest(req),
        id,
        itemId,
        parsed.data.quantity,
      )
      if ('error' in result) {
        const e = result.error
        if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
        if (e === 'order_not_open') {
          return fail(reply, 'Order is not open', 409, 'CONFLICT')
        }
        if (e === 'item_not_found') {
          return fail(reply, 'Item not found', 404)
        }
        if (e === 'item_sent') {
          return fail(reply, 'Producto enviado requiere aprobación para modificarse', 403, 'ITEM_SENT')
        }
        if (e === 'invalid_quantity') {
          return fail(reply, 'Invalid quantity', 400)
        }
      }
      return ok(reply, result.order)
    },
  )

  app.delete<{ Params: { id: string; itemId: string } }>(
    '/:id/items/:itemId',
    async (req, reply) => {
      const id = Number(req.params.id)
      const itemId = Number(req.params.itemId)
      if (!Number.isInteger(id) || !Number.isInteger(itemId)) {
        return fail(reply, 'Invalid id', 400)
      }
      const u = req.user as import('../../lib/tenant.js').JwtUserPayload
      const voidedBy = u.username || String(u.id)
      const bodyParsed = deleteItemBody.safeParse(req.body)
      const voidReason = bodyParsed.success ? bodyParsed.data.voidReason : undefined
      const result = await svc.removeOrderItem(
        restaurantIdFromRequest(req),
        id,
        itemId,
        voidedBy,
        voidReason,
      )
      if ('error' in result) {
        const e = result.error
        if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
        if (e === 'order_not_open') {
          return fail(reply, 'Order is not open', 409, 'CONFLICT')
        }
        if (e === 'item_not_found') {
          return fail(reply, 'Item not found', 404)
        }
        if (e === 'item_already_voided') {
          return fail(reply, 'Item ya fue anulado', 409, 'CONFLICT')
        }
      }
      return ok(reply, result.order)
    },
  )

  app.post<{ Params: { id: string } }>('/:id/send', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const u = req.user as import('../../lib/tenant.js').JwtUserPayload
    const result = await svc.sendOrderItems(restaurantIdFromRequest(req), id, u.username)
    if ('error' in result) {
      const e = result.error
      if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
      if (e === 'order_not_open') return fail(reply, 'Order is not open', 409, 'CONFLICT')
      if (e === 'no_pending_items') return fail(reply, 'No hay ítems pendientes para enviar', 409, 'CONFLICT')
    }
    return ok(reply, { order: result.order, printJobs: result.printJobs })
  })

  app.post<{ Params: { id: string } }>('/:id/pay', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) {
      return fail(reply, 'Invalid id', 400)
    }
    const parsed = payBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const result = await svc.payOrder(
      restaurantIdFromRequest(req),
      id,
      parsed.data.paymentMethod,
      parsed.data.tipAmount ?? 0,
    )
    if ('error' in result) {
      const e = result.error
      if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
      if (e === 'order_not_open') {
        return fail(reply, 'Order is not open', 409, 'CONFLICT')
      }
    }
    return ok(reply, result.order)
  })

  app.post<{ Params: { id: string } }>('/:id/move-items', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = moveItemsBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const result = await svc.moveOrderItems(
      restaurantIdFromRequest(req),
      id,
      parsed.data.items,
      parsed.data.targetTableId,
    )
    if ('error' in result) {
      const e = result.error
      if (e === 'source_order_not_found') return fail(reply, 'Source order not found', 404)
      if (e === 'source_order_not_open') return fail(reply, 'Source order is not open', 409, 'CONFLICT')
      if (e === 'target_table_not_found') return fail(reply, 'Target table not found', 404)
      if (e === 'same_table') return fail(reply, 'Source and target are the same table', 400, 'VALIDATION_ERROR')
      if (e === 'item_not_found') return fail(reply, 'Item not found in source order', 404)
      if (e === 'quantity_exceeds') return fail(reply, 'Quantity exceeds available in item', 400, 'VALIDATION_ERROR')
      if (e === 'invalid_quantity') return fail(reply, 'Invalid quantity', 400, 'VALIDATION_ERROR')
      if (e === 'no_items') return fail(reply, 'No items specified', 400, 'VALIDATION_ERROR')
    }
    return ok(reply, { sourceOrder: result.sourceOrder, targetOrder: result.targetOrder })
  })

  app.post<{ Params: { id: string } }>('/:id/merge', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = mergeBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const result = await svc.mergeOrders(
      restaurantIdFromRequest(req),
      id,
      parsed.data.targetTableId,
    )
    if ('error' in result) {
      const e = result.error
      if (e === 'source_order_not_found') return fail(reply, 'Source order not found', 404)
      if (e === 'source_order_not_open') return fail(reply, 'Source order is not open', 409, 'CONFLICT')
      if (e === 'target_table_not_found') return fail(reply, 'Target table not found', 404)
      if (e === 'same_table') return fail(reply, 'Source and target are the same table', 400, 'VALIDATION_ERROR')
    }
    return ok(reply, { targetOrder: result.targetOrder })
  })

  app.delete<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) {
      return fail(reply, 'Invalid id', 400)
    }
    const result = await svc.cancelOrder(restaurantIdFromRequest(req), id)
    if ('error' in result) {
      const e = result.error
      if (e === 'order_not_found') return fail(reply, 'Order not found', 404)
      if (e === 'order_not_open') return fail(reply, 'Order is not open', 409, 'CONFLICT')
      if (e === 'has_sent_items') return fail(reply, 'La orden tiene ítems enviados. Anúlalos con una aprobación antes de cancelar.', 403, 'HAS_SENT_ITEMS')
    }
    return ok(reply, result.order)
  })
}

export default ordersRoutes
