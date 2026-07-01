import { randomUUID } from 'node:crypto'
import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  pgEnum,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

export const tenants = pgTable('tenants', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow(),
})

export const restaurants = pgTable(
  'restaurants',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id)
      .notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    currency: text('currency').notNull().default('COP'), // COP | USD | MXN | EUR | ARS | BRL
    currencyLocale: text('currency_locale').notNull().default('es-CO'),
    telegramEnabled: boolean('telegram_enabled').notNull().default(false),
    telegramBotToken: text('telegram_bot_token'),
    telegramChatId: text('telegram_chat_id'),
    telegramNotifyVoidItem: boolean('telegram_notify_void_item').notNull().default(true),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (t) => ({
    tenantSlug: uniqueIndex('restaurants_tenant_slug_idx').on(t.tenantId, t.slug),
  }),
)

export const tableStatusEnum = pgEnum('table_status', [
  'available',
  'occupied',
  'waiting-for-bill',
  'dirty',
])

export const tables = pgTable('tables', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  name: text('name').notNull(),
  capacity: integer('capacity').default(4),
  active: boolean('active').default(true),
  status: text('status').notNull().default('available'),
  createdAt: timestamp('created_at').defaultNow(),
})

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  name: text('name').notNull(),
  color: text('color').default('#6366f1'),
  icon: text('icon').default('🍹'),
  sortOrder: integer('sort_order').default(0),
  isBottleCategory: boolean('is_bottle_category').default(false),
  active: boolean('active').default(true),
  printStation: text('print_station').notNull().default('bar'), // bar | kitchen | none
})

export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  categoryId: integer('category_id').references(() => categories.id),
  name: text('name').notNull(),
  price: real('price').notNull().default(0),
  active: boolean('active').default(true),
  imageUrl: text('image_url'),
})

export const bottleMeasures = pgTable('bottle_measures', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }),
  measureName: text('measure_name').notNull(),
  price: real('price').notNull(),
  sortOrder: integer('sort_order').default(0),
})

export const shifts = pgTable('shifts', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id').references(() => restaurants.id).notNull(),
  openedById: integer('opened_by_id'),
  openedByName: text('opened_by_name').notNull(),
  closedById: integer('closed_by_id'),
  closedByName: text('closed_by_name'),
  openedAt: timestamp('opened_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
  openingCash: real('opening_cash').notNull().default(0),
  closingCash: real('closing_cash'),
  status: text('status').notNull().default('open'), // open | closed
  notes: text('notes'),
})

export const orderStatusEnum = pgEnum('order_status', [
  'open',
  'paid',
  'cancelled',
])

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  tableId: integer('table_id').references(() => tables.id),
  tableName: text('table_name'),
  status: orderStatusEnum('status').default('open'),
  paymentMethod: text('payment_method'),
  notes: text('notes'),
  subtotal: real('subtotal').default(0),
  tax: real('tax').default(0),
  total: real('total').default(0),
  waiterId: integer('waiter_id').references(() => waiters.id, { onDelete: 'set null' }),
  shiftId: integer('shift_id').references(() => shifts.id, { onDelete: 'set null' }),
  tipAmount: real('tip_amount').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
  closedAt: timestamp('closed_at'),
})

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
  productName: text('product_name').notNull(),
  categoryName: text('category_name'),
  measureName: text('measure_name'),
  unitPrice: real('unit_price').notNull(),
  quantity: integer('quantity').default(1),
  subtotal: real('subtotal').notNull(),
  // Lifecycle: pending → sent → (voided | comped)
  status: text('status').notNull().default('pending'), // pending | sent | voided
  sentAt: timestamp('sent_at'),
  sentBy: text('sent_by'),
  voidedAt: timestamp('voided_at'),
  voidedBy: text('voided_by'),
  voidReason: text('void_reason'),
  compType: text('comp_type'), // customer_comp | owner_comp | staff_comp | service_recovery | promotion
  compedAt: timestamp('comped_at'),
  compedBy: text('comped_by'),
  // FK omitted in schema to avoid circular ref with approvalRequests; enforced in migration
  approvalRequestId: integer('approval_request_id'),
})

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id)
      .notNull(),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').default('admin'),
    pinHash: text('pin_hash'),
    active: boolean('active').default(true),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (t) => ({
    tenantUsername: uniqueIndex('users_tenant_username_idx').on(
      t.tenantId,
      t.username,
    ),
  }),
)

/**
 * Terminales POS (instalaciones del Electron).
 * Cada terminal tiene un appKey único — se embebe en la config del cliente
 * para que el login por PIN no exponga nunca el tenantSlug ni el restaurantSlug.
 */
export const posTerminals = pgTable('pos_terminals', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  name: text('name').notNull(),
  appKey: text('app_key').notNull().unique(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow(),
})

/** Meseros del POS: el PIN se guarda solo como hash bcrypt (columna pin_hash). */
export const waiters = pgTable(
  'waiters',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id)
      .notNull(),
    name: text('name').notNull(),
    code: text('code'),
    pinHash: text('pin_hash').notNull(),
    active: boolean('active').default(true),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (t) => ({
    restaurantCode: uniqueIndex('waiters_restaurant_code_idx').on(t.restaurantId, t.code),
  }),
)

export const approvalStatusEnum = pgEnum('approval_status', [
  'pending',
  'approved',
  'rejected',
  'expired',
  'failed',
])

/**
 * Solicitudes de aprobación remota: el jefe aprueba/rechaza por WhatsApp.
 * El token plano nunca se persiste; solo se guarda el SHA-256 (token_hash).
 */
export const sessions = pgTable('sessions', {
  id: text('id').primaryKey().$defaultFn(() => randomUUID()),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  waiterId: integer('waiter_id').references(() => waiters.id, { onDelete: 'cascade' }),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  device: text('device'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at').notNull().defaultNow(),
})

export const loginAttempts = pgTable('login_attempts', {
  id: text('id').primaryKey().$defaultFn(() => randomUUID()),
  identifier: text('identifier').notNull(),
  ipAddress: text('ip_address'),
  success: boolean('success').notNull(),
  reason: text('reason'),
  attemptedAt: timestamp('attempted_at').notNull().defaultNow(),
})

export const approvalRequests = pgTable('approval_requests', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id)
    .notNull(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  orderItemId: integer('order_item_id').references(() => orderItems.id, { onDelete: 'set null' }),
  requestedByUserId: integer('requested_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  requestedByWaiterId: integer('requested_by_waiter_id').references(() => waiters.id, {
    onDelete: 'set null',
  }),
  actionType: text('action_type').notNull(),
  payloadJson: text('payload_json').notNull(),
  reason: text('reason').notNull(),
  status: approvalStatusEnum('status').default('pending').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  decidedAt: timestamp('decided_at'),
  decidedByPhone: text('decided_by_phone'),
  resultJson: text('result_json'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
})
