import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  googleSub: text('google_sub').notNull().unique(),
  email: text().notNull(),
  name: text().notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$default(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$default(() => new Date())
    .$onUpdate(() => new Date()),
})

export const categories = sqliteTable('categories', {
  id: integer().primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  name: text().notNull(),
  kind: text({ enum: ['expense', 'income'] }).notNull(),
  emoji: text(),
}, table => [
  unique('categories_user_id_id_kind_unique').on(table.userId, table.id, table.kind),
  unique('categories_user_id_kind_name_unique').on(table.userId, table.kind, table.name),
  check('categories_kind_check', sql`${table.kind} IN ('expense', 'income')`),
])

export const wallets = sqliteTable('wallets', {
  id: integer().primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  name: text().notNull(),
}, table => [
  unique('wallets_user_id_id_unique').on(table.userId, table.id),
  unique('wallets_user_id_name_unique').on(table.userId, table.name),
])

export const transactions = sqliteTable('transactions', {
  id: integer().primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  occurredAt: integer('occurred_at', { mode: 'timestamp_ms' }).notNull(),
  kind: text({ enum: ['expense', 'income'] }).notNull(),
  amount: integer().notNull(),
  pointAmount: integer('point_amount').notNull().default(0),
  categoryId: integer('category_id'),
  walletId: integer('wallet_id'),
  memo: text().notNull().default(''),
  paypayTransactionId: text('paypay_transaction_id'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$default(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$default(() => new Date())
    .$onUpdate(() => new Date()),
}, table => [
  foreignKey({
    columns: [table.userId, table.categoryId, table.kind],
    foreignColumns: [categories.userId, categories.id, categories.kind],
  }),
  foreignKey({
    columns: [table.userId, table.walletId],
    foreignColumns: [wallets.userId, wallets.id],
  }),
  unique('transactions_user_id_paypay_transaction_id_unique').on(table.userId, table.paypayTransactionId),
  index('transactions_user_id_category_id_kind').on(table.userId, table.categoryId, table.kind),
  index('transactions_user_id_wallet_id').on(table.userId, table.walletId),
  index('transactions_user_occurred_at').on(table.userId, table.occurredAt),
  check('transactions_kind_check', sql`${table.kind} IN ('expense', 'income')`),
  check('transactions_amount_check', sql`${table.amount} >= 0`),
  check('transactions_point_amount_check', sql`${table.pointAmount} >= 0 AND ${table.pointAmount} <= ${table.amount}`),
  check('transactions_income_point_amount_check', sql`${table.kind} = 'expense' OR ${table.pointAmount} = 0`),
])
