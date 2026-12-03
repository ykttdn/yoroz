import { Hono } from 'hono'

import { db } from '../db'
import type { AppEnv } from '../types'
import {
  createCategory,
  createTransaction,
  deleteCategory,
  deleteTransaction,
  isDuplicateCategoryName,
  isForeignKeyViolation,
  listCategories,
  listTransactions,
  renameCategory,
  updateTransaction,
} from './repository'
import {
  createCategoryBodyValidator,
  idParamValidator,
  jsonValidator,
  monthQueryValidator,
  renameCategoryBodyValidator,
  transactionBodyValidator,
} from './validators'

const DUPLICATE_CATEGORY_NAME_ERROR = 'A category with this name already exists'
const UNAVAILABLE_CATEGORY_ERROR = 'No category of the same kind has this ID'

// Returns false for a null categoryId so that a foreign key violation of a transaction without a category isn't taken
// for a violation of the foreign key to categories. SQLite checks the foreign key to categories only when category_id
// isn't null, so the violation comes from the foreign key to users, which raises the same error. The foreign key to
// categories is violated when no category of the same user and the same kind has the categoryId
const isCategoryForeignKeyViolation = (error: unknown, categoryId: number | null) =>
  categoryId !== null && isForeignKeyViolation(error)

const finances = new Hono<AppEnv>()
  .get('/transactions', monthQueryValidator, async (c) => {
    const transactions = await listTransactions(db, c.get('user').id, c.req.valid('query').month)
    return c.json(transactions)
  })
  .post('/transactions', jsonValidator, transactionBodyValidator, async (c) => {
    const body = c.req.valid('json')
    try {
      const transaction = await createTransaction(db, c.get('user').id, body)
      return c.json(transaction, 201)
    } catch (error) {
      if (isCategoryForeignKeyViolation(error, body.categoryId)) {
        return c.json({ error: UNAVAILABLE_CATEGORY_ERROR }, 409)
      }
      throw error
    }
  })
  .put('/transactions/:id', idParamValidator, jsonValidator, transactionBodyValidator, async (c) => {
    const body = c.req.valid('json')
    try {
      const transaction = await updateTransaction(db, c.get('user').id, c.req.valid('param').id, body)
      if (!transaction) {
        return c.json({ error: 'Not found' }, 404)
      }
      return c.json(transaction)
    } catch (error) {
      if (isCategoryForeignKeyViolation(error, body.categoryId)) {
        return c.json({ error: UNAVAILABLE_CATEGORY_ERROR }, 409)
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
      if (isDuplicateCategoryName(error)) {
        return c.json({ error: DUPLICATE_CATEGORY_NAME_ERROR }, 409)
      }
      throw error
    }
  })
  .put('/categories/:id', idParamValidator, jsonValidator, renameCategoryBodyValidator, async (c) => {
    try {
      const category = await renameCategory(db, c.get('user').id, c.req.valid('param').id, c.req.valid('json').name)
      if (!category) {
        return c.json({ error: 'Not found' }, 404)
      }
      return c.json(category)
    } catch (error) {
      if (isDuplicateCategoryName(error)) {
        return c.json({ error: DUPLICATE_CATEGORY_NAME_ERROR }, 409)
      }
      throw error
    }
  })
  .delete('/categories/:id', idParamValidator, async (c) => {
    await deleteCategory(db, c.get('user').id, c.req.valid('param').id)
    return c.body(null, 204)
  })

export default finances
