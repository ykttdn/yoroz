import type { Transaction } from '../types'

export const transactionMenuButtonId = (transaction: Transaction) => `transaction-${transaction.id}-menu-button`
