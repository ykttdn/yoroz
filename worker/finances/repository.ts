import { and, asc, desc, DrizzleQueryError, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { categories, transactions, wallets } from '../db/schema'

const transactionColumns = {
  id: transactions.id,
  occurredAt: transactions.occurredAt,
  kind: transactions.kind,
  amount: transactions.amount,
  pointAmount: transactions.pointAmount,
  categoryId: transactions.categoryId,
  walletId: transactions.walletId,
  memo: transactions.memo,
}

export const listTransactions = (
  db: DrizzleD1Database,
  userId: number,
  { start, end }: { start: number, end: number },
) =>
  db.select(transactionColumns)
    .from(transactions)
    .where(and(
      eq(transactions.userId, userId),
      gte(transactions.occurredAt, new Date(start)),
      lt(transactions.occurredAt, new Date(end)),
    ))
    .orderBy(desc(transactions.occurredAt), desc(transactions.id))

type TransactionValues = Pick<
  typeof transactions.$inferInsert,
  'occurredAt' | 'kind' | 'amount' | 'pointAmount' | 'categoryId' | 'walletId' | 'memo'
>

export const createTransaction = async (db: DrizzleD1Database, userId: number, values: TransactionValues) => {
  const [transaction] = await db
    .insert(transactions)
    .values({ ...values, userId })
    .returning(transactionColumns)
  return transaction
}

export const updateTransaction = async (
  db: DrizzleD1Database,
  userId: number,
  id: number,
  values: TransactionValues,
) => {
  const updated = await db
    .update(transactions)
    .set(values)
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .returning(transactionColumns)
  return updated.at(0)
}

export const deleteTransaction = async (db: DrizzleD1Database, userId: number, id: number) => {
  await db.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
}

const categoryColumns = {
  id: categories.id,
  name: categories.name,
  kind: categories.kind,
  emoji: categories.emoji,
}

export const listCategories = (db: DrizzleD1Database, userId: number) =>
  db.select(categoryColumns)
    .from(categories)
    .where(eq(categories.userId, userId))
    .orderBy(asc(categories.id))

export const createCategory = async (
  db: DrizzleD1Database,
  userId: number,
  values: Pick<typeof categories.$inferInsert, 'name' | 'kind' | 'emoji'>,
) => {
  const [category] = await db
    .insert(categories)
    .values({ ...values, userId })
    .returning(categoryColumns)
  return category
}

export const updateCategory = async (
  db: DrizzleD1Database,
  userId: number,
  id: number,
  values: Pick<typeof categories.$inferInsert, 'name' | 'emoji'>,
) => {
  const updated = await db
    .update(categories)
    .set(values)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)))
    .returning(categoryColumns)
  return updated.at(0)
}

export const deleteCategory = async (db: DrizzleD1Database, userId: number, id: number) => {
  await db.batch([
    db.update(transactions)
      .set({ categoryId: null })
      .where(and(eq(transactions.userId, userId), eq(transactions.categoryId, id))),
    db.delete(categories)
      .where(and(eq(categories.id, id), eq(categories.userId, userId))),
  ])
}

const walletColumns = {
  id: wallets.id,
  name: wallets.name,
}

export const listWallets = (db: DrizzleD1Database, userId: number) =>
  db.select(walletColumns)
    .from(wallets)
    .where(eq(wallets.userId, userId))
    .orderBy(asc(wallets.id))

type WalletValues = Pick<typeof wallets.$inferInsert, 'name'>

export const createWallet = async (db: DrizzleD1Database, userId: number, values: WalletValues) => {
  const [wallet] = await db
    .insert(wallets)
    .values({ ...values, userId })
    .returning(walletColumns)
  return wallet
}

export const updateWallet = async (db: DrizzleD1Database, userId: number, id: number, values: WalletValues) => {
  const updated = await db
    .update(wallets)
    .set(values)
    .where(and(eq(wallets.id, id), eq(wallets.userId, userId)))
    .returning(walletColumns)
  return updated.at(0)
}

export const deleteWallet = async (db: DrizzleD1Database, userId: number, id: number) => {
  await db.batch([
    db.update(transactions)
      .set({ walletId: null })
      .where(and(eq(transactions.userId, userId), eq(transactions.walletId, id))),
    db.delete(wallets)
      .where(and(eq(wallets.id, id), eq(wallets.userId, userId))),
  ])
}

// Passes the values as one JSON string so that a query doesn't exceed D1's limit of 100 parameters
const jsonEach = (values: unknown[]) => sql`json_each(${JSON.stringify(values)})`

export const findPaypayImportMatches = async (
  db: DrizzleD1Database,
  userId: number,
  { paypayTransactionIds, memos }: { paypayTransactionIds: string[], memos: string[] },
) => {
  const rankedExpenses = db
    .select({
      memo: transactions.memo,
      categoryId: transactions.categoryId,
      recencyRank: sql<number>`row_number() over (
        partition by ${transactions.memo}
        order by ${transactions.occurredAt} desc, ${transactions.id} desc
      )`.as('recency_rank'),
    })
    .from(transactions)
    .where(and(
      eq(transactions.userId, userId),
      eq(transactions.kind, 'expense'),
      inArray(transactions.memo, sql`(select value from ${jsonEach(memos)})`),
    ))
    .as('ranked_expenses')

  const [registered, latestCategoriesByMemo] = await db.batch([
    db.select({ paypayTransactionId: sql<string>`${transactions.paypayTransactionId}` })
      .from(transactions)
      .where(and(
        eq(transactions.userId, userId),
        inArray(transactions.paypayTransactionId, sql`(select value from ${jsonEach(paypayTransactionIds)})`),
      )),
    db.select({ memo: rankedExpenses.memo, categoryId: rankedExpenses.categoryId })
      .from(rankedExpenses)
      .where(eq(rankedExpenses.recencyRank, 1)),
  ])

  return {
    registeredPaypayTransactionIds: registered.map(({ paypayTransactionId }) => paypayTransactionId),
    latestCategoriesByMemo,
  }
}

const PAYPAY_WALLET_NAME = 'PayPay'

type PaypayImportInput = {
  walletId?: number
  transactions: (
    Pick<TransactionValues, 'occurredAt' | 'categoryId' | 'memo'>
    & { paypayTransactionId: string, amount: number, pointAmount: number }
  )[]
}

export const importPaypayTransactions = async (
  db: DrizzleD1Database,
  userId: number,
  { walletId, transactions: importedTransactions }: PaypayImportInput,
) => {
  const importedRows = jsonEach(importedTransactions.map(({ occurredAt, ...values }) => ({
    ...values,
    occurredAt: occurredAt.getTime(),
  })))
  const paypayWalletId = sql`(
    select ${wallets.id}
    from ${wallets}
    where ${wallets.userId} = ${userId} and ${wallets.name} = ${PAYPAY_WALLET_NAME}
  )`
  const now = Date.now()

  // Drizzle inserts the values of a raw select by position, so the values selected in insertTransactions must
  // follow the column order of the transactions table in schema.ts.
  // "where true" is needed so that SQLite doesn't parse "on conflict" as the ON clause of a join.
  const insertTransactions = db
    .insert(transactions)
    .select(sql`
      select
        null,
        ${userId},
        value ->> 'occurredAt',
        'expense',
        value ->> 'amount',
        value ->> 'pointAmount',
        value ->> 'categoryId',
        ${walletId ?? paypayWalletId},
        value ->> 'memo',
        value ->> 'paypayTransactionId',
        ${now},
        ${now}
      from ${importedRows}
      where true
    `)
    .onConflictDoNothing({ target: [transactions.userId, transactions.paypayTransactionId] })

  if (walletId !== undefined) {
    const result = await insertTransactions
    return result.meta.changes
  }

  const insertPaypayWalletIfMissing = db
    .insert(wallets)
    .values({ userId, name: PAYPAY_WALLET_NAME })
    .onConflictDoNothing({ target: [wallets.userId, wallets.name] })

  const [, result] = await db.batch([insertPaypayWalletIfMissing, insertTransactions])
  return result.meta.changes
}

// Drizzle wraps the database error in DrizzleQueryError, except for the errors of db.batch
const unwrapDatabaseError = (error: unknown) =>
  error instanceof DrizzleQueryError ? error.cause : error

export const isForeignKeyViolation = (error: unknown) =>
  String(unwrapDatabaseError(error)).includes('FOREIGN KEY constraint failed')

export const isUniqueViolation = (error: unknown) =>
  String(unwrapDatabaseError(error)).includes('UNIQUE constraint failed')
