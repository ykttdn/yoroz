import type { Transaction } from '../types'

export const signedAmountOf = ({ kind, amount }: Pick<Transaction, 'kind' | 'amount'>) =>
  kind === 'expense' ? -amount : amount

export const amountMinusPointsOf = ({ amount, pointAmount }: Transaction) => amount - pointAmount

export const netAmountOf = (transactionsToSum: Transaction[]) =>
  transactionsToSum.reduce(
    (sum, transaction) =>
      sum + signedAmountOf({ kind: transaction.kind, amount: amountMinusPointsOf(transaction) }),
    0,
  )

export const amountFormat = new Intl.NumberFormat('ja-JP')

// The sign tells income from expenses, so the amount doesn't rely on its color alone. Intl.NumberFormat writes a
// hyphen-minus for a negative number, so the sign is added here to write the minus sign U+2212 instead
export const formatSignedAmount = (signedAmount: number) => {
  const digits = amountFormat.format(Math.abs(signedAmount))
  if (signedAmount > 0) {
    return `+${digits}`
  }
  if (signedAmount < 0) {
    return `−${digits}`
  }
  return digits
}
