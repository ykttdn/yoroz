import { zValidator } from '@hono/zod-validator'
import { createMiddleware } from 'hono/factory'
import { validator } from 'hono/validator'
import { z } from 'zod'

import { categories, transactions } from '../db/schema'
import { isInYearRange, isMinuteTimestamp, MAX_YEAR, MIN_YEAR, monthRange } from './datetime'
import {
  MAX_AMOUNT,
  MAX_CATEGORY_NAME_LENGTH,
  MAX_MEMO_LENGTH,
  MAX_PAYPAY_IMPORT_COUNT,
  MAX_WALLET_NAME_LENGTH,
  PAYPAY_TRANSACTION_ID_PATTERN,
} from './limits'

export const monthQueryValidator = validator('query', (value, c) => {
  const range = typeof value.month === 'string' ? monthRange(value.month) : undefined
  if (!range) {
    return c.json({ error: `month must be a YYYY-MM month from ${MIN_YEAR}-01 to ${MAX_YEAR}-12` }, 400)
  }
  return { month: range }
})

export const idParamValidator = validator('param', (value, c) => {
  const id = /^[1-9]\d*$/.test(value.id) ? Number(value.id) : NaN
  if (!Number.isSafeInteger(id)) {
    return c.json({ error: 'Not found' }, 404)
  }
  return { id }
})

// Otherwise zValidator validates {} when the Content-Type isn't JSON, and throws a plain-text 400 when the body isn't
// valid JSON.
export const jsonValidator = createMiddleware(async (c, next) => {
  if (!/^application\/json(;|$)/i.test(c.req.header('Content-Type') ?? '')) {
    return c.json({ error: 'Content-Type must be application/json' }, 400)
  }
  try {
    await c.req.json()
  } catch {
    return c.json({ error: 'The body must be valid JSON' }, 400)
  }
  await next()
})

const OCCURRED_AT_FORMAT_ERROR = 'occurredAt must be a UTC timestamp on the minute'
const OCCURRED_AT_YEAR_ERROR = `occurredAt must be in the years ${MIN_YEAR} to ${MAX_YEAR} in Japan time`
const KIND_ERROR = 'kind must be expense or income'
const AMOUNT_ERROR = `amount must be an integer from 0 to ${MAX_AMOUNT}`
const POINT_AMOUNT_ERROR = 'pointAmount must be an integer from 0 to the amount'
const CATEGORY_ID_ERROR = 'categoryId must be a category ID or null'
const WALLET_ID_ERROR = 'walletId must be a wallet ID or null'

const memoSchema = z.string({ error: 'memo must be a string' })
  .max(MAX_MEMO_LENGTH, { error: `memo must be at most ${MAX_MEMO_LENGTH} characters` })

const commonTransactionFields = {
  occurredAt: z.string({ error: OCCURRED_AT_FORMAT_ERROR })
    .refine(isMinuteTimestamp, { error: OCCURRED_AT_FORMAT_ERROR, abort: true })
    .refine(isInYearRange, { error: OCCURRED_AT_YEAR_ERROR })
    .transform(value => new Date(value)),
  amount: z.int({ error: AMOUNT_ERROR })
    .nonnegative({ error: AMOUNT_ERROR })
    .max(MAX_AMOUNT, { error: AMOUNT_ERROR }),
  pointAmount: z.int({ error: POINT_AMOUNT_ERROR })
    .nonnegative({ error: POINT_AMOUNT_ERROR }),
  categoryId: z.int({ error: CATEGORY_ID_ERROR })
    .positive({ error: CATEGORY_ID_ERROR })
    .nullable(),
  memo: memoSchema,
}

export const transactionBodyValidator = zValidator(
  'json',
  z.object({
    ...commonTransactionFields,
    kind: z.enum(transactions.kind.enumValues, { error: KIND_ERROR }),
    walletId: z.int({ error: WALLET_ID_ERROR })
      .positive({ error: WALLET_ID_ERROR })
      .nullable(),
  }, { error: 'The body must be a JSON object' })
    .refine(({ amount, pointAmount }) => pointAmount <= amount, { error: POINT_AMOUNT_ERROR })
    .refine(({ kind, pointAmount }) => kind === 'expense' || pointAmount === 0, {
      error: 'pointAmount must be 0 for income',
    }),
  (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400)
    }
  },
)

const PAYPAY_TRANSACTION_ID_ERROR
  = 'paypayTransactionId must be 1 to 100 letters, digits, -, _, or #, and not only -'
const PAYPAY_TRANSACTION_IDS_ERROR
  = `paypayTransactionIds must be an array of at most ${MAX_PAYPAY_IMPORT_COUNT} transaction IDs`
const MEMOS_ERROR = `memos must be an array of at most ${MAX_PAYPAY_IMPORT_COUNT} memos`

const paypayTransactionIdSchema = z.string({ error: PAYPAY_TRANSACTION_ID_ERROR })
  .regex(PAYPAY_TRANSACTION_ID_PATTERN, { error: PAYPAY_TRANSACTION_ID_ERROR })

export const findPaypayImportMatchesBodyValidator = zValidator(
  'json',
  z.object({
    paypayTransactionIds: z.array(paypayTransactionIdSchema, { error: PAYPAY_TRANSACTION_IDS_ERROR })
      .max(MAX_PAYPAY_IMPORT_COUNT, { error: PAYPAY_TRANSACTION_IDS_ERROR }),
    memos: z.array(memoSchema, { error: MEMOS_ERROR })
      .max(MAX_PAYPAY_IMPORT_COUNT, { error: MEMOS_ERROR }),
  }, { error: 'The body must be a JSON object' }),
  (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400)
    }
  },
)

const IMPORT_WALLET_ID_ERROR = 'walletId must be a wallet ID or omitted'
const IMPORT_TRANSACTIONS_ERROR = `transactions must be an array of 1 to ${MAX_PAYPAY_IMPORT_COUNT} transactions`

const importedTransactionSchema = z
  .object({
    ...commonTransactionFields,
    paypayTransactionId: paypayTransactionIdSchema,
  }, { error: 'Each transaction must be a JSON object' })
  .refine(({ amount, pointAmount }) => pointAmount <= amount, { error: POINT_AMOUNT_ERROR })

export const paypayImportBodyValidator = zValidator(
  'json',
  z.object({
    walletId: z.int({ error: IMPORT_WALLET_ID_ERROR })
      .positive({ error: IMPORT_WALLET_ID_ERROR })
      .optional(),
    transactions: z.array(importedTransactionSchema, { error: IMPORT_TRANSACTIONS_ERROR })
      .min(1, { error: IMPORT_TRANSACTIONS_ERROR })
      .max(MAX_PAYPAY_IMPORT_COUNT, { error: IMPORT_TRANSACTIONS_ERROR })
      .refine(
        (importedTransactions) => {
          const uniqueIds = new Set(importedTransactions.map(transaction => transaction.paypayTransactionId))
          return uniqueIds.size === importedTransactions.length
        },
        { error: 'paypayTransactionId must be unique in the request' },
      ),
  }, { error: 'The body must be a JSON object' }),
  (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400)
    }
  },
)

// Normalized and trimmed before the checks, so that the length checks see a name of only spaces as empty
// and a decomposed kana as one character, and the unique constraint sees the same name in decomposed kana
// or with padding as a duplicate
const nameSchema = (maxLength: number) => z.string({ error: 'name must be a string' })
  .normalize('NFC')
  .trim()
  .min(1, { error: 'name must not be empty' })
  .max(maxLength, { error: `name must be at most ${maxLength} characters` })

const graphemeSegmenter = new Intl.Segmenter()

// Counted in graphemes rather than in string length, since an emoji with a skin tone or joined from several emoji with
// ZWJ is one grapheme made of several code points
const isSingleGrapheme = (value: string) => [...graphemeSegmenter.segment(value)].length === 1

const EMOJI_ERROR = 'emoji must be a single character or null'

const categoryEmojiSchema = z.string({ error: EMOJI_ERROR })
  .refine(isSingleGrapheme, { error: EMOJI_ERROR })
  .nullable()

export const createCategoryBodyValidator = zValidator(
  'json',
  z.object({
    name: nameSchema(MAX_CATEGORY_NAME_LENGTH),
    kind: z.enum(categories.kind.enumValues, { error: KIND_ERROR }),
    emoji: categoryEmojiSchema,
  }, { error: 'The body must be a JSON object' }),
  (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400)
    }
  },
)

export const updateCategoryBodyValidator = zValidator(
  'json',
  z.object({
    name: nameSchema(MAX_CATEGORY_NAME_LENGTH),
    emoji: categoryEmojiSchema,
  }, { error: 'The body must be a JSON object' }),
  (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400)
    }
  },
)

export const walletBodyValidator = zValidator(
  'json',
  z.object({ name: nameSchema(MAX_WALLET_NAME_LENGTH) }, { error: 'The body must be a JSON object' }),
  (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400)
    }
  },
)
