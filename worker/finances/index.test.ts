import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { beforeEach, describe, expect, it } from 'vitest'

import { categories, transactions, users, wallets } from '../db/schema'
import app from '../index'
import { SESSION_COOKIE } from '../session'
import { client, signedSession } from '../test/helpers'

const db = drizzle(env.DB)

const signedInUser = async (email: string) => {
  const [user] = await db
    .insert(users)
    .values({ googleSub: email, email, name: email })
    .returning({ id: users.id })
  return { id: user.id, session: await signedSession({ sub: String(user.id), email, name: email }) }
}

const transactionsApi = ({ session }: { session: string }) => client({ session }).api.finances.transactions

const insertTransaction = async (
  userId: number,
  occurredAt: string,
  values: Partial<typeof transactions.$inferInsert> = {},
) => {
  const [transaction] = await db
    .insert(transactions)
    .values({ userId, occurredAt: new Date(occurredAt), kind: 'expense', amount: 1000, ...values })
    .returning({ id: transactions.id })
  return transaction.id
}

const categoriesApi = ({ session }: { session: string }) => client({ session }).api.finances.categories

const insertCategory = async (
  userId: number,
  name: string,
  kind: 'expense' | 'income' = 'expense',
  emoji: string | null = null,
) => {
  const [category] = await db
    .insert(categories)
    .values({ userId, name, kind, emoji })
    .returning({ id: categories.id })
  return category.id
}

const unavailableCategories: [string, (userId: number, kind: 'expense' | 'income') => Promise<number>][] = [
  [
    'a category of the other kind',
    (userId, kind) => insertCategory(userId, 'Test category A', kind === 'expense' ? 'income' : 'expense'),
  ],
  [
    'a category of another user',
    async (_, kind) => {
      const [other] = await db
        .insert(users)
        .values({ googleSub: 'other@example.com', email: 'other@example.com', name: 'other@example.com' })
        .returning({ id: users.id })
      return insertCategory(other.id, 'Test category A', kind)
    },
  ],
  [
    'a category that was deleted before another of the same kind was added',
    async (userId, kind) => {
      const categoryId = await insertCategory(userId, 'Test category A', kind)
      await db.delete(categories).where(eq(categories.id, categoryId))
      await insertCategory(userId, 'Test category B', kind)
      return categoryId
    },
  ],
]

const walletsApi = ({ session }: { session: string }) => client({ session }).api.finances.wallets

const insertWallet = async (userId: number, name: string) => {
  const [wallet] = await db
    .insert(wallets)
    .values({ userId, name })
    .returning({ id: wallets.id })
  return wallet.id
}

const unavailableWallets: [string, (userId: number) => Promise<number>][] = [
  [
    'a wallet of another user',
    async () => {
      const [other] = await db
        .insert(users)
        .values({ googleSub: 'other@example.com', email: 'other@example.com', name: 'other@example.com' })
        .returning({ id: users.id })
      return insertWallet(other.id, 'Test wallet A')
    },
  ],
  [
    'a wallet that was deleted before another was added',
    async (userId) => {
      const walletId = await insertWallet(userId, 'Test wallet A')
      await db.delete(wallets).where(eq(wallets.id, walletId))
      await insertWallet(userId, 'Test wallet B')
      return walletId
    },
  ],
]

const paypayImportApi = ({ session }: { session: string }) => client({ session }).api.finances['paypay-import']

const malformedIds: [string, (id: number) => string][] = [
  ['a word', () => 'abc'],
  ['a hex', id => `0x${id.toString(16)}`],
  ['an exponent', id => `${id}e0`],
  ['a decimal', id => `${id}.0`],
]

describe('/api/finances', () => {
  beforeEach(async () => {
    await db.delete(transactions)
    await db.delete(categories)
    await db.delete(wallets)
    await db.delete(users)
  })

  describe('GET /api/finances/transactions', () => {
    it('returns a transaction with its time in UTC, its point amount, its category, and its wallet', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'expense')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const transactionId = await insertTransaction(
        alice.id,
        '2026-09-01T01:00:00.000Z',
        { kind: 'expense', amount: 1200, pointAmount: 300, categoryId, walletId, memo: 'Lunch' },
      )

      const res = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual([{
        id: transactionId,
        occurredAt: '2026-09-01T01:00:00.000Z',
        kind: 'expense',
        amount: 1200,
        pointAmount: 300,
        categoryId,
        walletId,
        memo: 'Lunch',
      }])
    })

    it('returns the transactions newest first', async () => {
      const alice = await signedInUser('alice@example.com')
      const older = await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z')
      const newer = await insertTransaction(alice.id, '2026-09-02T01:00:00.000Z')
      // Shares its minute with `newer`, so only the ID decides which comes first
      const newest = await insertTransaction(alice.id, '2026-09-02T01:00:00.000Z')

      const res = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      expect(await res.json()).toEqual([
        expect.objectContaining({ id: newest }),
        expect.objectContaining({ id: newer }),
        expect.objectContaining({ id: older }),
      ])
    })

    it('splits months in Japan time', async () => {
      const alice = await signedInUser('alice@example.com')
      // 23:59 on August 31 in Japan time
      const lastMinuteOfAugust = await insertTransaction(alice.id, '2026-08-31T14:59:00.000Z')
      // 00:00 on September 1 in Japan time
      const firstMinuteOfSeptember = await insertTransaction(alice.id, '2026-08-31T15:00:00.000Z')

      const august = await transactionsApi(alice).$get({ query: { month: '2026-08' } })
      const september = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      expect(await august.json()).toEqual([expect.objectContaining({ id: lastMinuteOfAugust })])
      expect(await september.json()).toEqual([expect.objectContaining({ id: firstMinuteOfSeptember })])
    })

    it('leaves out the transactions of other users', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertTransaction(bob.id, '2026-09-01T01:00:00.000Z')

      const res = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      expect(await res.json()).toEqual([])
    })

    it('rejects a request without a month', async () => {
      const alice = await signedInUser('alice@example.com')

      // @ts-expect-error The type requires a month, but the server still has to reject a request without one
      const res = await transactionsApi(alice).$get({ query: {} })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'month must be a YYYY-MM month from 2000-01 to 2099-12' })
    })

    it.each([
      ['out of range', '2026-13'],
      ['before the year 2000', '1999-12'],
      ['after the year 2099', '2100-01'],
      ['that is not YYYY-MM', '2026-9'],
    ])('rejects a month %s', async (_, month) => {
      const alice = await signedInUser('alice@example.com')

      const res = await transactionsApi(alice).$get({ query: { month } })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'month must be a YYYY-MM month from 2000-01 to 2099-12' })
    })
  })

  describe('POST /api/finances/transactions', () => {
    const body = {
      occurredAt: '2026-09-27T01:30:00.000Z',
      kind: 'expense' as const,
      amount: 1200,
      pointAmount: 300,
      categoryId: null,
      walletId: null,
      memo: 'Lunch',
    }

    it('creates a transaction for the signed-in user', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await transactionsApi(alice).$post({ json: body })

      expect(res.status).toBe(201)
      const created = await res.json()
      expect(created).toEqual({ id: expect.any(Number), ...body })
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([created])
    })

    it('puts the transaction in a category of the same kind', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'expense')
      const json = { ...body, categoryId }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it('puts the transaction in a wallet', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const json = { ...body, walletId }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it('ignores the keys it does not accept', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, id: 999_999 }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      const created = await res.json()
      expect(created).toEqual({ id: expect.any(Number), ...body })
      expect(created).not.toMatchObject({ id: 999_999 })
    })

    it('accepts a zero amount', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, amount: 0, pointAmount: 0 }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it('accepts the largest amount', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, amount: 1_000_000 }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it('accepts a pointAmount equal to the amount', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, pointAmount: body.amount }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it('accepts the longest memo', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, memo: 'a'.repeat(200) }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it.each([
      ['null as the body', null, 'The body must be a JSON object'],
      ['an array as the body', [], 'The body must be a JSON object'],
      [
        'a timestamp before the year 2000 in Japan time',
        { ...body, occurredAt: '1999-12-31T14:59:00.000Z' },
        'occurredAt must be in the years 2000 to 2099 in Japan time',
      ],
      [
        'a timestamp after the year 2099 in Japan time',
        { ...body, occurredAt: '2099-12-31T15:00:00.000Z' },
        'occurredAt must be in the years 2000 to 2099 in Japan time',
      ],
      [
        'a timestamp with an offset',
        { ...body, occurredAt: '2026-09-27T10:30:00.000+09:00' },
        'occurredAt must be a UTC timestamp on the minute',
      ],
      [
        'a timestamp with seconds',
        { ...body, occurredAt: '2026-09-27T01:30:15.000Z' },
        'occurredAt must be a UTC timestamp on the minute',
      ],
      ['an unknown kind', { ...body, kind: 'transfer' }, 'kind must be expense or income'],
      ['a negative amount', { ...body, amount: -1 }, 'amount must be an integer from 0 to 1000000'],
      ['a fractional amount', { ...body, amount: 1.5 }, 'amount must be an integer from 0 to 1000000'],
      ['an amount over the limit', { ...body, amount: 1_000_001 }, 'amount must be an integer from 0 to 1000000'],
      ['an amount as a string', { ...body, amount: '1200' }, 'amount must be an integer from 0 to 1000000'],
      [
        'a body without pointAmount',
        { ...body, pointAmount: undefined },
        'pointAmount must be an integer from 0 to the amount',
      ],
      ['a negative pointAmount', { ...body, pointAmount: -1 }, 'pointAmount must be an integer from 0 to the amount'],
      [
        'a fractional pointAmount',
        { ...body, pointAmount: 1.5 },
        'pointAmount must be an integer from 0 to the amount',
      ],
      [
        'a pointAmount over the amount',
        { ...body, pointAmount: body.amount + 1 },
        'pointAmount must be an integer from 0 to the amount',
      ],
      [
        'a pointAmount as a string',
        { ...body, pointAmount: '300' },
        'pointAmount must be an integer from 0 to the amount',
      ],
      ['a pointAmount for income', { ...body, kind: 'income' }, 'pointAmount must be 0 for income'],
      ['a body without categoryId', { ...body, categoryId: undefined }, 'categoryId must be a category ID or null'],
      ['a zero categoryId', { ...body, categoryId: 0 }, 'categoryId must be a category ID or null'],
      ['a categoryId as a string', { ...body, categoryId: '1' }, 'categoryId must be a category ID or null'],
      ['a body without walletId', { ...body, walletId: undefined }, 'walletId must be a wallet ID or null'],
      ['a zero walletId', { ...body, walletId: 0 }, 'walletId must be a wallet ID or null'],
      ['a walletId as a string', { ...body, walletId: '1' }, 'walletId must be a wallet ID or null'],
      ['a body without memo', { ...body, memo: undefined }, 'memo must be a string'],
      ['a memo that is not a string', { ...body, memo: 1 }, 'memo must be a string'],
      ['a memo over the limit', { ...body, memo: 'a'.repeat(201) }, 'memo must be at most 200 characters'],
    ])('rejects %s', async (_, json, error) => {
      const alice = await signedInUser('alice@example.com')

      // @ts-expect-error The type rules these bodies out, but the server still has to reject them
      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error })
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([])
    })

    it.each(unavailableCategories)('rejects %s without creating the transaction', async (_, insertUnavailable) => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, categoryId: await insertUnavailable(alice.id, body.kind) }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'The category or the wallet is not available' })
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([])
    })

    it.each(unavailableWallets)('rejects %s without creating the transaction', async (_, insertUnavailable) => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, walletId: await insertUnavailable(alice.id) }

      const res = await transactionsApi(alice).$post({ json })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'The category or the wallet is not available' })
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([])
    })
  })

  describe('PUT /api/finances/transactions/:id', () => {
    const body = {
      occurredAt: '2026-09-28T03:00:00.000Z',
      kind: 'income' as const,
      amount: 5000,
      pointAmount: 0,
      categoryId: null,
      walletId: null,
      memo: 'Refund',
    }

    it('replaces the transaction with the body', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'expense')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const transactionId = await insertTransaction(
        alice.id,
        '2026-09-27T01:30:00.000Z',
        { pointAmount: 300, categoryId, walletId, memo: 'Lunch' },
      )

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json: body })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: transactionId, ...body })
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([{ id: transactionId, ...body }])
    })

    it('keeps createdAt and renews updatedAt', async () => {
      const alice = await signedInUser('alice@example.com')
      const insertedAt = new Date('2026-09-27T01:30:00.000Z')
      const transactionId = await insertTransaction(
        alice.id,
        '2026-09-27T01:30:00.000Z',
        { createdAt: insertedAt, updatedAt: insertedAt },
      )

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json: body })

      expect(res.status).toBe(200)
      const [row] = await db
        .select({ createdAt: transactions.createdAt, updatedAt: transactions.updatedAt })
        .from(transactions)
        .where(eq(transactions.id, transactionId))
      expect(row.createdAt).toEqual(insertedAt)
      expect(row.updatedAt.getTime()).toBeGreaterThan(insertedAt.getTime())
    })

    it('keeps the PayPay transaction ID', async () => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(
        alice.id,
        '2026-09-27T01:30:00.000Z',
        { paypayTransactionId: '0001-TEST' },
      )

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json: body })

      expect(res.status).toBe(200)
      const matches = await paypayImportApi(alice)['find-matches'].$post({
        json: { paypayTransactionIds: ['0001-TEST'], memos: [] },
      })
      expect(await matches.json()).toMatchObject({ registeredPaypayTransactionIds: ['0001-TEST'] })
    })

    it('puts the transaction in a category of the same kind', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'income')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      const json = { ...body, categoryId }

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: transactionId, ...json })
    })

    it('moves the transaction to another wallet', async () => {
      const alice = await signedInUser('alice@example.com')
      const oldWalletId = await insertWallet(alice.id, 'Test wallet A')
      const newWalletId = await insertWallet(alice.id, 'Test wallet B')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z', { walletId: oldWalletId })
      const json = { ...body, walletId: newWalletId }

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: transactionId, ...json })
    })

    it('does not find a transaction of another user', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const transactionId = await insertTransaction(bob.id, '2026-09-27T01:30:00.000Z')
      const before = await transactionsApi(bob).$get({ query: { month: '2026-09' } })

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const after = await transactionsApi(bob).$get({ query: { month: '2026-09' } })
      expect(await after.json()).toEqual(await before.json())
    })

    it('does not find a transaction that does not exist', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: '1' }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
    })

    it('does not find a deleted transaction and keeps the one added after the deletion', async () => {
      const alice = await signedInUser('alice@example.com')
      const deletedId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      await db.delete(transactions).where(eq(transactions.id, deletedId))
      await insertTransaction(alice.id, '2026-09-28T01:30:00.000Z')
      const before = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(deletedId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const after = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await after.json()).toEqual(await before.json())
    })

    it.each(malformedIds)('does not find a transaction for an id written as %s', async (_, write) => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      const before = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: write(transactionId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const after = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await after.json()).toEqual(await before.json())
    })

    it('rejects an invalid body and keeps the transaction', async () => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      const before = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      const res = await transactionsApi(alice)[':id'].$put({
        param: { id: String(transactionId) },
        json: { ...body, amount: -1 },
      })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'amount must be an integer from 0 to 1000000' })
      const after = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await after.json()).toEqual(await before.json())
    })

    it.each(unavailableCategories)('rejects %s and keeps the transaction', async (_, insertUnavailable) => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      const json = { ...body, categoryId: await insertUnavailable(alice.id, body.kind) }
      const before = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'The category or the wallet is not available' })
      const after = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await after.json()).toEqual(await before.json())
    })

    it.each(unavailableWallets)('rejects %s and keeps the transaction', async (_, insertUnavailable) => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      const json = { ...body, walletId: await insertUnavailable(alice.id) }
      const before = await transactionsApi(alice).$get({ query: { month: '2026-09' } })

      const res = await transactionsApi(alice)[':id'].$put({ param: { id: String(transactionId) }, json })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'The category or the wallet is not available' })
      const after = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await after.json()).toEqual(await before.json())
    })
  })

  describe('DELETE /api/finances/transactions/:id', () => {
    it('deletes only the transaction with the id', async () => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')
      const otherId = await insertTransaction(alice.id, '2026-09-28T01:30:00.000Z')

      const res = await transactionsApi(alice)[':id'].$delete({ param: { id: String(transactionId) } })

      expect(res.status).toBe(204)
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([expect.objectContaining({ id: otherId })])
    })

    it('keeps a transaction of another user, answering as if it were gone', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const transactionId = await insertTransaction(bob.id, '2026-09-27T01:30:00.000Z')

      const res = await transactionsApi(alice)[':id'].$delete({ param: { id: String(transactionId) } })

      expect(res.status).toBe(204)
      const list = await transactionsApi(bob).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([expect.objectContaining({ id: transactionId })])
    })

    it('succeeds for a transaction that does not exist', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await transactionsApi(alice)[':id'].$delete({ param: { id: '1' } })

      expect(res.status).toBe(204)
    })

    it.each(malformedIds)('does not find a transaction for an id written as %s', async (_, write) => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')

      const res = await transactionsApi(alice)[':id'].$delete({ param: { id: write(transactionId) } })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([expect.objectContaining({ id: transactionId })])
    })

    it('keeps the transaction when another site sends the request', async () => {
      const alice = await signedInUser('alice@example.com')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z')

      const res = await transactionsApi(alice)[':id'].$delete(
        { param: { id: String(transactionId) } },
        { headers: { Origin: 'https://evil.example.com' } },
      )

      expect(res.status).toBe(403)
      const list = await transactionsApi(alice).$get({ query: { month: '2026-09' } })
      expect(await list.json()).toEqual([expect.objectContaining({ id: transactionId })])
    })
  })

  describe('GET /api/finances/categories', () => {
    it('returns the ID, name, kind, and emoji of a category', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'income', '🧪')

      const res = await categoriesApi(alice).$get()

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual([{ id: categoryId, name: 'Test category A', kind: 'income', emoji: '🧪' }])
    })

    it('leaves out the categories of other users', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertCategory(bob.id, 'Test category A')

      const res = await categoriesApi(alice).$get()

      expect(await res.json()).toEqual([])
    })
  })

  describe('POST /api/finances/categories', () => {
    const body = { name: 'Test category A', kind: 'expense' as const, emoji: '🧪' }

    it('creates a category for the signed-in user', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await categoriesApi(alice).$post({ json: body })

      expect(res.status).toBe(201)
      const created = await res.json()
      expect(created).toEqual({ id: expect.any(Number), ...body })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([created])
    })

    it('removes half-width and full-width spaces around the name', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await categoriesApi(alice).$post({ json: { ...body, name: ' 　Test category A　 ' } })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...body })
    })

    it('accepts the longest name', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { ...body, name: 'a'.repeat(30) }

      const res = await categoriesApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it('measures the length of a name after composing decomposed katakana', async () => {
      const alice = await signedInUser('alice@example.com')

      // 60 characters as sent, but 30 once each voiced pair becomes one character
      const res = await categoriesApi(alice).$post({ json: { ...body, name: 'ガ'.normalize('NFD').repeat(30) } })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...body, name: 'ガ'.repeat(30) })
    })

    it.each([
      ['an emoji with a skin tone', '👍🏽'],
      ['an emoji joined with ZWJ', '👨‍👩‍👧'],
      ['the emoji of a flag', '🇯🇵'],
      ['the emoji of a keycap', '1️⃣'],
      ['a letter', 'a'],
    ])('accepts %s as the emoji', async (_, emoji) => {
      const alice = await signedInUser('alice@example.com')

      const res = await categoriesApi(alice).$post({ json: { ...body, emoji } })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...body, emoji })
    })

    it.each([
      ['null as the body', null, 'The body must be a JSON object'],
      ['a name of only spaces', { ...body, name: ' 　 ' }, 'name must not be empty'],
      ['a name over the limit', { ...body, name: 'a'.repeat(31) }, 'name must be at most 30 characters'],
      ['a name that is not a string', { ...body, name: 1 }, 'name must be a string'],
      ['an unknown kind', { ...body, kind: 'transfer' }, 'kind must be expense or income'],
      ['a body without emoji', { ...body, emoji: undefined }, 'emoji must be a single character or null'],
      ['two emoji', { ...body, emoji: '🧪🧪' }, 'emoji must be a single character or null'],
      ['an emoji followed by a letter', { ...body, emoji: '🧪a' }, 'emoji must be a single character or null'],
      ['an empty emoji', { ...body, emoji: '' }, 'emoji must be a single character or null'],
      ['an emoji that is not a string', { ...body, emoji: 1 }, 'emoji must be a single character or null'],
    ])('rejects %s', async (_, json, error) => {
      const alice = await signedInUser('alice@example.com')

      // @ts-expect-error The type rules these bodies out, but the server still has to reject them
      const res = await categoriesApi(alice).$post({ json })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([])
    })

    it('rejects a name the user already has under the same kind', async () => {
      const alice = await signedInUser('alice@example.com')
      const existingId = await insertCategory(alice.id, body.name, body.kind, body.emoji)

      const res = await categoriesApi(alice).$post({ json: body })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'A category with this name already exists' })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([{ id: existingId, ...body }])
    })

    it('accepts a name the user already has under the other kind', async () => {
      const alice = await signedInUser('alice@example.com')
      await insertCategory(alice.id, body.name, 'income')

      const res = await categoriesApi(alice).$post({ json: body })

      expect(res.status).toBe(201)
    })

    it('accepts a name that another user already has', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertCategory(bob.id, body.name)

      const res = await categoriesApi(alice).$post({ json: body })

      expect(res.status).toBe(201)
    })
  })

  describe('PUT /api/finances/categories/:id', () => {
    const body = { name: 'Test category renamed', emoji: '🧪' }

    it('renames the category and sets its emoji', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'income')

      const res = await categoriesApi(alice)[':id'].$put({ param: { id: String(categoryId) }, json: body })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: categoryId, ...body, kind: 'income' })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([{ id: categoryId, ...body, kind: 'income' }])
    })

    it('takes the emoji off the category when emoji is null', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'expense', '🧪')

      const res = await categoriesApi(alice)[':id'].$put({
        param: { id: String(categoryId) },
        json: { name: body.name, emoji: null },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: categoryId, name: body.name, kind: 'expense', emoji: null })
    })

    it('saves decomposed katakana as composed', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')

      const res = await categoriesApi(alice)[':id'].$put({
        param: { id: String(categoryId) },
        json: { name: 'テストカテゴリ'.normalize('NFD'), emoji: null },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(expect.objectContaining({ id: categoryId, name: 'テストカテゴリ' }))
    })

    it('ignores a kind in the body', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'income')

      const res = await categoriesApi(alice)[':id'].$put({
        param: { id: String(categoryId) },
        // @ts-expect-error The type rules out a kind, but the server still has to leave the category's kind as it is
        json: { ...body, kind: 'expense' },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: categoryId, ...body, kind: 'income' })
    })

    it('accepts the name the category already has', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')

      const res = await categoriesApi(alice)[':id'].$put({
        param: { id: String(categoryId) },
        json: { name: 'Test category A', emoji: null },
      })

      expect(res.status).toBe(200)
    })

    it('rejects a name another category has under the same kind and keeps the name', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')
      await insertCategory(alice.id, body.name)

      const res = await categoriesApi(alice)[':id'].$put({ param: { id: String(categoryId) }, json: body })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'A category with this name already exists' })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([
        expect.objectContaining({ id: categoryId, name: 'Test category A' }),
        expect.objectContaining({ name: body.name }),
      ])
    })

    it('accepts a name another category has under the other kind', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A', 'expense')
      await insertCategory(alice.id, body.name, 'income')

      const res = await categoriesApi(alice)[':id'].$put({ param: { id: String(categoryId) }, json: body })

      expect(res.status).toBe(200)
    })

    it('does not find a category of another user', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const categoryId = await insertCategory(bob.id, 'Test category A')

      const res = await categoriesApi(alice)[':id'].$put({ param: { id: String(categoryId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await categoriesApi(bob).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: categoryId, name: 'Test category A' })])
    })

    it('does not find a category that does not exist', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await categoriesApi(alice)[':id'].$put({ param: { id: '1' }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
    })

    it.each(malformedIds)('does not find a category for an id written as %s', async (_, write) => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')

      const res = await categoriesApi(alice)[':id'].$put({ param: { id: write(categoryId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: categoryId, name: 'Test category A' })])
    })

    it.each([
      ['null as the body', null, 'The body must be a JSON object'],
      ['a name of only spaces', { name: ' ', emoji: null }, 'name must not be empty'],
      ['a body without emoji', { ...body, emoji: undefined }, 'emoji must be a single character or null'],
      ['two emoji', { ...body, emoji: '🧪🧪' }, 'emoji must be a single character or null'],
    ])('rejects %s and keeps the name', async (_, json, error) => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')

      // @ts-expect-error The type rules out null and a body without emoji, but the server still has to reject them
      const res = await categoriesApi(alice)[':id'].$put({ param: { id: String(categoryId) }, json })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: categoryId, name: 'Test category A' })])
    })
  })

  describe('DELETE /api/finances/categories/:id', () => {
    const transactionCategoryId = async (transactionId: number) => {
      const [row] = await db
        .select({ categoryId: transactions.categoryId })
        .from(transactions)
        .where(eq(transactions.id, transactionId))
      return row.categoryId
    }

    it('deletes only the category with the id', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')
      const otherId = await insertCategory(alice.id, 'Test category B')

      const res = await categoriesApi(alice)[':id'].$delete({ param: { id: String(categoryId) } })

      expect(res.status).toBe(204)
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: otherId })])
    })

    it('removes the deleted category from its own transactions only', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')
      const otherId = await insertCategory(alice.id, 'Test category B')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z', { categoryId })
      const otherTransactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z', { categoryId: otherId })

      const res = await categoriesApi(alice)[':id'].$delete({ param: { id: String(categoryId) } })

      expect(res.status).toBe(204)
      expect(await transactionCategoryId(transactionId)).toBeNull()
      expect(await transactionCategoryId(otherTransactionId)).toBe(otherId)
    })

    it('keeps a category of another user and its transactions in it, answering as if it were gone', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const categoryId = await insertCategory(bob.id, 'Test category A')
      const transactionId = await insertTransaction(bob.id, '2026-09-27T01:30:00.000Z', { categoryId })

      const res = await categoriesApi(alice)[':id'].$delete({ param: { id: String(categoryId) } })

      expect(res.status).toBe(204)
      const list = await categoriesApi(bob).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: categoryId })])
      expect(await transactionCategoryId(transactionId)).toBe(categoryId)
    })

    it('succeeds for a category that does not exist', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await categoriesApi(alice)[':id'].$delete({ param: { id: '1' } })

      expect(res.status).toBe(204)
    })

    it.each(malformedIds)('does not find a category for an id written as %s', async (_, write) => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')

      const res = await categoriesApi(alice)[':id'].$delete({ param: { id: write(categoryId) } })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await categoriesApi(alice).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: categoryId })])
    })
  })

  describe('GET /api/finances/wallets', () => {
    it('returns the ID and name of a wallet', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')

      const res = await walletsApi(alice).$get()

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual([{ id: walletId, name: 'Test wallet A' }])
    })

    it('leaves out the wallets of other users', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertWallet(bob.id, 'Test wallet A')

      const res = await walletsApi(alice).$get()

      expect(await res.json()).toEqual([])
    })
  })

  describe('POST /api/finances/wallets', () => {
    const body = { name: 'Test wallet A' }

    it('creates a wallet for the signed-in user', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await walletsApi(alice).$post({ json: body })

      expect(res.status).toBe(201)
      const created = await res.json()
      expect(created).toEqual({ id: expect.any(Number), ...body })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([created])
    })

    it('removes half-width and full-width spaces around the name', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await walletsApi(alice).$post({ json: { name: ' 　Test wallet A　 ' } })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...body })
    })

    it('accepts the longest name', async () => {
      const alice = await signedInUser('alice@example.com')
      const json = { name: 'a'.repeat(30) }

      const res = await walletsApi(alice).$post({ json })

      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: expect.any(Number), ...json })
    })

    it.each([
      ['null as the body', null, 'The body must be a JSON object'],
      ['a name of only spaces', { name: ' 　 ' }, 'name must not be empty'],
      ['a name over the limit', { name: 'a'.repeat(31) }, 'name must be at most 30 characters'],
      ['a name that is not a string', { name: 1 }, 'name must be a string'],
    ])('rejects %s', async (_, json, error) => {
      const alice = await signedInUser('alice@example.com')

      // @ts-expect-error The type rules some of these bodies out, but the server still has to reject them
      const res = await walletsApi(alice).$post({ json })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([])
    })

    it('rejects a name the user already has', async () => {
      const alice = await signedInUser('alice@example.com')
      const existingId = await insertWallet(alice.id, body.name)

      const res = await walletsApi(alice).$post({ json: body })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'A wallet with this name already exists' })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([{ id: existingId, ...body }])
    })

    it('accepts a name that another user already has', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertWallet(bob.id, body.name)

      const res = await walletsApi(alice).$post({ json: body })

      expect(res.status).toBe(201)
    })
  })

  describe('PUT /api/finances/wallets/:id', () => {
    const body = { name: 'Test wallet renamed' }

    it('renames the wallet', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')

      const res = await walletsApi(alice)[':id'].$put({ param: { id: String(walletId) }, json: body })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ id: walletId, ...body })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([{ id: walletId, ...body }])
    })

    it('accepts the name the wallet already has', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')

      const res = await walletsApi(alice)[':id'].$put({
        param: { id: String(walletId) },
        json: { name: 'Test wallet A' },
      })

      expect(res.status).toBe(200)
    })

    it('rejects a name another wallet has and keeps the name', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const otherId = await insertWallet(alice.id, body.name)

      const res = await walletsApi(alice)[':id'].$put({ param: { id: String(walletId) }, json: body })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'A wallet with this name already exists' })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([{ id: walletId, name: 'Test wallet A' }, { id: otherId, ...body }])
    })

    it('does not find a wallet of another user', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const walletId = await insertWallet(bob.id, 'Test wallet A')

      const res = await walletsApi(alice)[':id'].$put({ param: { id: String(walletId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await walletsApi(bob).$get()
      expect(await list.json()).toEqual([{ id: walletId, name: 'Test wallet A' }])
    })

    it('does not find a wallet that does not exist', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await walletsApi(alice)[':id'].$put({ param: { id: '1' }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
    })

    it.each(malformedIds)('does not find a wallet for an id written as %s', async (_, write) => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')

      const res = await walletsApi(alice)[':id'].$put({ param: { id: write(walletId) }, json: body })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([{ id: walletId, name: 'Test wallet A' }])
    })

    it('rejects an invalid body and keeps the name', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')

      const res = await walletsApi(alice)[':id'].$put({ param: { id: String(walletId) }, json: { name: ' ' } })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'name must not be empty' })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([{ id: walletId, name: 'Test wallet A' }])
    })
  })

  describe('DELETE /api/finances/wallets/:id', () => {
    const transactionWalletId = async (transactionId: number) => {
      const [row] = await db
        .select({ walletId: transactions.walletId })
        .from(transactions)
        .where(eq(transactions.id, transactionId))
      return row.walletId
    }

    it('deletes only the wallet with the id', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const otherId = await insertWallet(alice.id, 'Test wallet B')

      const res = await walletsApi(alice)[':id'].$delete({ param: { id: String(walletId) } })

      expect(res.status).toBe(204)
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: otherId })])
    })

    it('removes the deleted wallet from its own transactions only', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const otherId = await insertWallet(alice.id, 'Test wallet B')
      const transactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z', { walletId })
      const otherTransactionId = await insertTransaction(alice.id, '2026-09-27T01:30:00.000Z', { walletId: otherId })

      const res = await walletsApi(alice)[':id'].$delete({ param: { id: String(walletId) } })

      expect(res.status).toBe(204)
      expect(await transactionWalletId(transactionId)).toBeNull()
      expect(await transactionWalletId(otherTransactionId)).toBe(otherId)
    })

    it('keeps a wallet of another user and its transactions in it, answering as if it were gone', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const walletId = await insertWallet(bob.id, 'Test wallet A')
      const transactionId = await insertTransaction(bob.id, '2026-09-27T01:30:00.000Z', { walletId })

      const res = await walletsApi(alice)[':id'].$delete({ param: { id: String(walletId) } })

      expect(res.status).toBe(204)
      const list = await walletsApi(bob).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: walletId })])
      expect(await transactionWalletId(transactionId)).toBe(walletId)
    })

    it('succeeds for a wallet that does not exist', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await walletsApi(alice)[':id'].$delete({ param: { id: '1' } })

      expect(res.status).toBe(204)
    })

    it.each(malformedIds)('does not find a wallet for an id written as %s', async (_, write) => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')

      const res = await walletsApi(alice)[':id'].$delete({ param: { id: write(walletId) } })

      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'Not found' })
      const list = await walletsApi(alice).$get()
      expect(await list.json()).toEqual([expect.objectContaining({ id: walletId })])
    })
  })

  describe('POST /api/finances/paypay-import/find-matches', () => {
    it('returns the PayPay transaction IDs the user has registered', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { paypayTransactionId: '0001-TEST_#' })
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { paypayTransactionId: '0002-TEST' })
      await insertTransaction(bob.id, '2026-09-01T01:00:00.000Z', { paypayTransactionId: '0003-TEST' })

      const res = await paypayImportApi(alice)['find-matches'].$post({
        json: { paypayTransactionIds: ['0001-TEST_#', '0003-TEST'], memos: [] },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ registeredPaypayTransactionIds: ['0001-TEST_#'] })
    })

    it('returns the category of the newest expense for each memo', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryA = await insertCategory(alice.id, 'Test category A')
      const categoryB = await insertCategory(alice.id, 'Test category B')
      await insertTransaction(alice.id, '2026-09-02T01:00:00.000Z', { memo: 'Test shop A', categoryId: categoryA })
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { memo: 'Test shop A', categoryId: categoryB })
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { memo: 'Test shop B', categoryId: categoryA })
      // Shares its minute with the transaction above, so only the ID makes it the newest
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { memo: 'Test shop B', categoryId: categoryB })
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { memo: 'Test shop C', categoryId: categoryA })
      await insertTransaction(alice.id, '2026-09-02T01:00:00.000Z', { memo: 'Test shop C' })
      await insertTransaction(alice.id, '2026-09-01T01:00:00.000Z', { memo: 'Test shop D', categoryId: categoryA })

      const res = await paypayImportApi(alice)['find-matches'].$post({
        json: { paypayTransactionIds: [], memos: ['Test shop A', 'Test shop B', 'Test shop C'] },
      })

      expect(res.status).toBe(200)
      const { latestCategoriesByMemo } = await res.json() as { latestCategoriesByMemo: unknown[] }
      expect(latestCategoriesByMemo).toHaveLength(3)
      expect(latestCategoriesByMemo).toEqual(expect.arrayContaining([
        { memo: 'Test shop A', categoryId: categoryA },
        { memo: 'Test shop B', categoryId: categoryB },
        { memo: 'Test shop C', categoryId: null },
      ]))
    })

    it('leaves out the categories of income and of other users', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      const incomeCategoryId = await insertCategory(alice.id, 'Test category A', 'income')
      const bobCategoryId = await insertCategory(bob.id, 'Test category B')
      await insertTransaction(
        alice.id,
        '2026-09-01T01:00:00.000Z',
        { kind: 'income', memo: 'Test shop A', categoryId: incomeCategoryId },
      )
      await insertTransaction(bob.id, '2026-09-01T01:00:00.000Z', { memo: 'Test shop A', categoryId: bobCategoryId })

      const res = await paypayImportApi(alice)['find-matches'].$post({
        json: { paypayTransactionIds: [], memos: ['Test shop A'] },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ latestCategoriesByMemo: [] })
    })

    it('accepts 2000 transaction IDs and 2000 memos', async () => {
      const alice = await signedInUser('alice@example.com')
      const paypayTransactionIds = Array.from({ length: 2000 }, (_, i) => `${i}-TEST`)
      const memos = Array.from({ length: 2000 }, (_, i) => `Test shop ${i}`)
      await insertTransaction(
        alice.id,
        '2026-09-01T01:00:00.000Z',
        { memo: 'Test shop 1999', paypayTransactionId: '1999-TEST' },
      )

      const res = await paypayImportApi(alice)['find-matches'].$post({ json: { paypayTransactionIds, memos } })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        registeredPaypayTransactionIds: ['1999-TEST'],
        latestCategoriesByMemo: [{ memo: 'Test shop 1999', categoryId: null }],
      })
    })

    it.each([
      ['null as the body', null, 'The body must be a JSON object'],
      [
        'a body without paypayTransactionIds',
        { memos: [] },
        'paypayTransactionIds must be an array of at most 2000 transaction IDs',
      ],
      [
        '2001 transaction IDs',
        { paypayTransactionIds: Array.from({ length: 2001 }, (_, i) => `${i}-TEST`), memos: [] },
        'paypayTransactionIds must be an array of at most 2000 transaction IDs',
      ],
      [
        'an empty transaction ID',
        { paypayTransactionIds: [''], memos: [] },
        'paypayTransactionId must be 1 to 100 letters, digits, -, _, or #, and not only -',
      ],
      [
        'a transaction ID with characters that are not allowed',
        { paypayTransactionIds: ['1.23E+19'], memos: [] },
        'paypayTransactionId must be 1 to 100 letters, digits, -, _, or #, and not only -',
      ],
      [
        'a transaction ID of only hyphens',
        { paypayTransactionIds: ['-'], memos: [] },
        'paypayTransactionId must be 1 to 100 letters, digits, -, _, or #, and not only -',
      ],
      [
        'a transaction ID over 100 characters',
        { paypayTransactionIds: ['0'.repeat(101)], memos: [] },
        'paypayTransactionId must be 1 to 100 letters, digits, -, _, or #, and not only -',
      ],
      [
        'a body without memos',
        { paypayTransactionIds: [] },
        'memos must be an array of at most 2000 memos',
      ],
      [
        '2001 memos',
        { paypayTransactionIds: [], memos: Array.from({ length: 2001 }, (_, i) => `Test shop ${i}`) },
        'memos must be an array of at most 2000 memos',
      ],
      [
        'a memo over the limit',
        { paypayTransactionIds: [], memos: ['a'.repeat(201)] },
        'memo must be at most 200 characters',
      ],
    ])('rejects %s', async (_, json, error) => {
      const alice = await signedInUser('alice@example.com')

      // @ts-expect-error The type rules some of these bodies out, but the server still has to reject them
      const res = await paypayImportApi(alice)['find-matches'].$post({ json })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error })
    })
  })

  describe('POST /api/finances/paypay-import', () => {
    const importedTransaction = {
      paypayTransactionId: '0001-TEST',
      occurredAt: '2026-09-27T01:30:00.000Z',
      amount: 1200,
      pointAmount: 300,
      categoryId: null,
      memo: 'Test shop A',
    }

    const storedTransactions = (userId: number) =>
      db.select().from(transactions).where(eq(transactions.userId, userId)).orderBy(transactions.id)

    const storedWallets = (userId: number) =>
      db.select({ id: wallets.id, name: wallets.name }).from(wallets).where(eq(wallets.userId, userId))

    it('saves every value of the transactions as expenses in the chosen wallet', async () => {
      const alice = await signedInUser('alice@example.com')
      const categoryId = await insertCategory(alice.id, 'Test category A')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const startedAt = Date.now()

      const res = await paypayImportApi(alice).$post({
        json: {
          walletId,
          transactions: [
            { ...importedTransaction, categoryId },
            {
              paypayTransactionId: '0002-TEST',
              occurredAt: '2026-09-28T01:30:00.000Z',
              amount: 0,
              pointAmount: 0,
              categoryId: null,
              memo: 'Test shop B',
            },
          ],
        },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ registeredCount: 2 })
      const stored = await storedTransactions(alice.id)
      expect(stored).toEqual([
        {
          id: expect.any(Number),
          userId: alice.id,
          occurredAt: new Date('2026-09-27T01:30:00.000Z'),
          kind: 'expense',
          amount: 1200,
          pointAmount: 300,
          categoryId,
          walletId,
          memo: 'Test shop A',
          paypayTransactionId: '0001-TEST',
          createdAt: expect.any(Date),
          updatedAt: expect.any(Date),
        },
        {
          id: expect.any(Number),
          userId: alice.id,
          occurredAt: new Date('2026-09-28T01:30:00.000Z'),
          kind: 'expense',
          amount: 0,
          pointAmount: 0,
          categoryId: null,
          walletId,
          memo: 'Test shop B',
          paypayTransactionId: '0002-TEST',
          createdAt: expect.any(Date),
          updatedAt: expect.any(Date),
        },
      ])
      expect(stored[0].createdAt.getTime()).toBeGreaterThanOrEqual(startedAt)
      expect(stored[0].updatedAt).toEqual(stored[0].createdAt)
    })

    it('skips only the transactions already registered', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'Test wallet A')
      const registeredId = await insertTransaction(
        alice.id,
        '2026-09-01T01:00:00.000Z',
        { amount: 500, paypayTransactionId: '0001-TEST' },
      )

      const res = await paypayImportApi(alice).$post({
        json: {
          walletId,
          transactions: [importedTransaction, { ...importedTransaction, paypayTransactionId: '0002-TEST' }],
        },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ registeredCount: 1 })
      expect(await storedTransactions(alice.id)).toEqual([
        expect.objectContaining({ id: registeredId, amount: 500, paypayTransactionId: '0001-TEST' }),
        expect.objectContaining({ amount: 1200, paypayTransactionId: '0002-TEST' }),
      ])
    })

    it('registers a transaction ID that another user has registered', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertTransaction(bob.id, '2026-09-01T01:00:00.000Z', { paypayTransactionId: '0001-TEST' })

      const res = await paypayImportApi(alice).$post({
        json: { transactions: [importedTransaction] },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ registeredCount: 1 })
      expect(await storedTransactions(alice.id)).toEqual([
        expect.objectContaining({ paypayTransactionId: '0001-TEST' }),
      ])
    })

    it('registers 2000 transactions at once', async () => {
      const alice = await signedInUser('alice@example.com')

      const res = await paypayImportApi(alice).$post({
        json: {
          transactions: Array.from({ length: 2000 }, (_, i) => ({
            ...importedTransaction,
            paypayTransactionId: `${i}-TEST`,
          })),
        },
      })

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ registeredCount: 2000 })
      expect(await storedTransactions(alice.id)).toHaveLength(2000)
    })

    it('creates the PayPay wallet when the user has none', async () => {
      const alice = await signedInUser('alice@example.com')
      const bob = await signedInUser('bob@example.com')
      await insertWallet(bob.id, 'PayPay')

      const res = await paypayImportApi(alice).$post({
        json: { transactions: [importedTransaction] },
      })

      expect(res.status).toBe(200)
      const userWallets = await storedWallets(alice.id)
      expect(userWallets).toEqual([{ id: expect.any(Number), name: 'PayPay' }])
      expect(await storedTransactions(alice.id)).toEqual([
        expect.objectContaining({ walletId: userWallets[0].id }),
      ])
    })

    it('uses the PayPay wallet the user already has', async () => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertWallet(alice.id, 'PayPay')

      const res = await paypayImportApi(alice).$post({
        json: { transactions: [importedTransaction] },
      })

      expect(res.status).toBe(200)
      expect(await storedWallets(alice.id)).toEqual([{ id: walletId, name: 'PayPay' }])
      expect(await storedTransactions(alice.id)).toEqual([expect.objectContaining({ walletId })])
    })

    it.each(unavailableCategories)(
      'rejects %s without registering any transaction or creating the PayPay wallet',
      async (_, insertUnavailable) => {
        const alice = await signedInUser('alice@example.com')
        const categoryId = await insertUnavailable(alice.id, 'expense')

        const res = await paypayImportApi(alice).$post({
          json: {
            transactions: [
              importedTransaction,
              { ...importedTransaction, paypayTransactionId: '0002-TEST', categoryId },
            ],
          },
        })

        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({ error: 'The category or the wallet is not available' })
        expect(await storedTransactions(alice.id)).toEqual([])
        expect(await storedWallets(alice.id)).toEqual([])
      },
    )

    it.each(unavailableWallets)('rejects %s without registering any transaction', async (_, insertUnavailable) => {
      const alice = await signedInUser('alice@example.com')
      const walletId = await insertUnavailable(alice.id)

      const res = await paypayImportApi(alice).$post({
        json: { walletId, transactions: [importedTransaction] },
      })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'The category or the wallet is not available' })
      expect(await storedTransactions(alice.id)).toEqual([])
    })

    const transactionsError = 'transactions must be an array of 1 to 2000 transactions'

    it.each([
      ['null as the body', null, 'The body must be a JSON object'],
      [
        'null as walletId',
        { walletId: null, transactions: [importedTransaction] },
        'walletId must be a wallet ID or omitted',
      ],
      [
        'a zero walletId',
        { walletId: 0, transactions: [importedTransaction] },
        'walletId must be a wallet ID or omitted',
      ],
      ['a body without transactions', { transactions: undefined }, transactionsError],
      ['no transactions', { transactions: [] }, transactionsError],
      [
        '2001 transactions',
        {
          transactions: Array.from({ length: 2001 }, (_, i) => ({
            ...importedTransaction,
            paypayTransactionId: `${i}-TEST`,
          })),
        },
        transactionsError,
      ],
      ['null as a transaction', { transactions: [null] }, 'Each transaction must be a JSON object'],
      [
        'a timestamp with seconds',
        { transactions: [{ ...importedTransaction, occurredAt: '2026-09-27T01:30:15.000Z' }] },
        'occurredAt must be a UTC timestamp on the minute',
      ],
      [
        'an amount over the limit',
        { transactions: [{ ...importedTransaction, amount: 1_000_001 }] },
        'amount must be an integer from 0 to 1000000',
      ],
      [
        'a pointAmount over the amount',
        { transactions: [{ ...importedTransaction, pointAmount: 1201 }] },
        'pointAmount must be an integer from 0 to the amount',
      ],
      [
        'a zero categoryId',
        { transactions: [{ ...importedTransaction, categoryId: 0 }] },
        'categoryId must be a category ID or null',
      ],
      [
        'a memo over the limit',
        { transactions: [{ ...importedTransaction, memo: 'a'.repeat(201) }] },
        'memo must be at most 200 characters',
      ],
      [
        'a transaction ID with characters that are not allowed',
        { transactions: [{ ...importedTransaction, paypayTransactionId: '1.23E+19' }] },
        'paypayTransactionId must be 1 to 100 letters, digits, -, _, or #, and not only -',
      ],
      [
        'a transaction ID repeated in the request',
        { transactions: [importedTransaction, importedTransaction] },
        'paypayTransactionId must be unique in the request',
      ],
    ])('rejects %s', async (_, json, error) => {
      const alice = await signedInUser('alice@example.com')

      // @ts-expect-error The type rules some of these bodies out, but the server still has to reject them
      const res = await paypayImportApi(alice).$post({ json })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error })
      expect(await storedTransactions(alice.id)).toEqual([])
    })
  })

  describe('a request body that is not JSON', () => {
    // jsonValidator is attached to each route on its own, so a route taking a JSON body
    // goes unchecked unless it has a row here
    const routesTakingJson = [
      ['POST', '/api/finances/transactions'],
      ['PUT', '/api/finances/transactions/1'],
      ['POST', '/api/finances/categories'],
      ['PUT', '/api/finances/categories/1'],
      ['POST', '/api/finances/wallets'],
      ['PUT', '/api/finances/wallets/1'],
      ['POST', '/api/finances/paypay-import/find-matches'],
      ['POST', '/api/finances/paypay-import'],
    ]

    // Sent without the typed client, so that each route needs only a method and a path in the table
    const sendBody = async (method: string, path: string, init: { headers?: Record<string, string>, body: string }) => {
      const alice = await signedInUser('alice@example.com')
      return app.request(path, {
        method,
        headers: { Origin: 'http://localhost', Cookie: `${SESSION_COOKIE}=${alice.session}`, ...init.headers },
        body: init.body,
      }, env)
    }

    it.each(routesTakingJson)('%s %s rejects a body that is not valid JSON', async (method, path) => {
      const res = await sendBody(method, path, { headers: { 'Content-Type': 'application/json' }, body: '{"test":' })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'The body must be valid JSON' })
    })

    it.each(routesTakingJson)('%s %s rejects a body sent without the JSON Content-Type', async (method, path) => {
      // Without a Content-Type header, a string body is sent as text/plain
      const res = await sendBody(method, path, { body: '{}' })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'Content-Type must be application/json' })
    })
  })
})
