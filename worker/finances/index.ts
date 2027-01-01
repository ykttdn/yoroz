import { Hono } from 'hono'

import { db } from '../db'
import type { AppEnv } from '../types'
import {
  createCategory,
  createTransaction,
  createWallet,
  deleteCategory,
  deleteTransaction,
  deleteWallet,
  findPaypayImportMatches,
  importPaypayTransactions,
  isForeignKeyViolation,
  isUniqueViolation,
  listCategories,
  listTransactions,
  listWallets,
  updateCategory,
  updateTransaction,
  updateWallet,
} from './repository'
import {
  createCategoryBodyValidator,
  findPaypayImportMatchesBodyValidator,
  idParamValidator,
  jsonValidator,
  monthQueryValidator,
  paypayImportBodyValidator,
  transactionBodyValidator,
  updateCategoryBodyValidator,
  walletBodyValidator,
} from './validators'

const DUPLICATE_CATEGORY_NAME_ERROR = 'A category with this name already exists'
const DUPLICATE_WALLET_NAME_ERROR = 'A wallet with this name already exists'
const UNAVAILABLE_CATEGORY_OR_WALLET_ERROR = 'The category or the wallet is not available'

const finances = new Hono<AppEnv>()
  .get('/transactions', monthQueryValidator, async (c) => {
    const transactions = await listTransactions(db, c.get('user').id, c.req.valid('query').month)
    return c.json(transactions)
  })
  .post('/transactions', jsonValidator, transactionBodyValidator, async (c) => {
    try {
      const transaction = await createTransaction(db, c.get('user').id, c.req.valid('json'))
      return c.json(transaction, 201)
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        return c.json({ error: UNAVAILABLE_CATEGORY_OR_WALLET_ERROR }, 409)
      }
      throw error
    }
  })
  .put('/transactions/:id', idParamValidator, jsonValidator, transactionBodyValidator, async (c) => {
    try {
      const transaction = await updateTransaction(db, c.get('user').id, c.req.valid('param').id, c.req.valid('json'))
      if (!transaction) {
        return c.json({ error: 'Not found' }, 404)
      }
      return c.json(transaction)
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        return c.json({ error: UNAVAILABLE_CATEGORY_OR_WALLET_ERROR }, 409)
      }
      throw error
    }
  })
  .delete('/transactions/:id', idParamValidator, async (c) => {
    await deleteTransaction(db, c.get('user').id, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .get('/categories', async (c) => {
    const userCategories = await listCategories(db, c.get('user').id)
    return c.json(userCategories)
  })
  .post('/categories', jsonValidator, createCategoryBodyValidator, async (c) => {
    try {
      const category = await createCategory(db, c.get('user').id, c.req.valid('json'))
      return c.json(category, 201)
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: DUPLICATE_CATEGORY_NAME_ERROR }, 409)
      }
      throw error
    }
  })
  .put('/categories/:id', idParamValidator, jsonValidator, updateCategoryBodyValidator, async (c) => {
    try {
      const category = await updateCategory(db, c.get('user').id, c.req.valid('param').id, c.req.valid('json'))
      if (!category) {
        return c.json({ error: 'Not found' }, 404)
      }
      return c.json(category)
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: DUPLICATE_CATEGORY_NAME_ERROR }, 409)
      }
      throw error
    }
  })
  .delete('/categories/:id', idParamValidator, async (c) => {
    await deleteCategory(db, c.get('user').id, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .get('/wallets', async (c) => {
    const userWallets = await listWallets(db, c.get('user').id)
    return c.json(userWallets)
  })
  .post('/wallets', jsonValidator, walletBodyValidator, async (c) => {
    try {
      const wallet = await createWallet(db, c.get('user').id, c.req.valid('json'))
      return c.json(wallet, 201)
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: DUPLICATE_WALLET_NAME_ERROR }, 409)
      }
      throw error
    }
  })
  .put('/wallets/:id', idParamValidator, jsonValidator, walletBodyValidator, async (c) => {
    try {
      const wallet = await updateWallet(db, c.get('user').id, c.req.valid('param').id, c.req.valid('json'))
      if (!wallet) {
        return c.json({ error: 'Not found' }, 404)
      }
      return c.json(wallet)
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: DUPLICATE_WALLET_NAME_ERROR }, 409)
      }
      throw error
    }
  })
  .delete('/wallets/:id', idParamValidator, async (c) => {
    await deleteWallet(db, c.get('user').id, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/paypay-import/find-matches', jsonValidator, findPaypayImportMatchesBodyValidator, async (c) => {
    const matches = await findPaypayImportMatches(db, c.get('user').id, c.req.valid('json'))
    return c.json(matches)
  })
  .post('/paypay-import', jsonValidator, paypayImportBodyValidator, async (c) => {
    try {
      const registeredCount = await importPaypayTransactions(db, c.get('user').id, c.req.valid('json'))
      return c.json({ registeredCount })
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        return c.json({ error: UNAVAILABLE_CATEGORY_OR_WALLET_ERROR }, 409)
      }
      throw error
    }
  })

export default finances
