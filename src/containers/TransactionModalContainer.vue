<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { computed, ref, useTemplateRef, watch } from 'vue'

import { api, isNotFound, ResponseError } from '../api'
import TransactionModal, { type TransactionModalErrorKind } from '../components/TransactionModal.vue'
import { CATEGORIES_QUERY_KEY, useCategoriesQuery } from '../composables/useCategoriesQuery'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import { useWalletsQuery, WALLETS_QUERY_KEY } from '../composables/useWalletsQuery'
import { fromDateTimeLocal, toDateTimeLocal } from '../finances/datetime'
import type { Transaction } from '../types'

// Edits the transaction when one is given, and adds a new one when none is given
const { transaction = undefined } = defineProps<{ transaction?: Transaction }>()

const emit = defineEmits<{ close: [] }>()

const modal = useTemplateRef('modal')

const kind = ref<Transaction['kind']>(transaction?.kind ?? 'expense')
const amount = ref<number | ''>(transaction?.amount ?? '')
const pointAmount = ref<number | ''>(transaction?.pointAmount || '')
const occurredAt = ref(toDateTimeLocal(transaction ? new Date(transaction.occurredAt) : new Date()))
const categoryId = ref(transaction?.categoryId ?? null)
const walletId = ref(transaction?.walletId ?? null)
const memo = ref(transaction?.memo ?? '')

// Each category belongs to one kind, so changing the kind swaps categoryId for the one last chosen under the new kind,
// both to keep the server from rejecting the transaction and to keep the category chosen for a kind from being lost
// when the kind is changed and then changed back
const chosenCategoryIdsByKind: Record<Transaction['kind'], number | null> = { expense: null, income: null }
watch(kind, (newKind, oldKind) => {
  chosenCategoryIdsByKind[oldKind] = categoryId.value
  categoryId.value = chosenCategoryIdsByKind[newKind]
})

const {
  data: categories,
  isPending: isCategoriesPending,
  isLoadingError: isCategoriesLoadingError,
} = useCategoriesQuery()

const {
  data: wallets,
  isPending: isWalletsPending,
  isLoadingError: isWalletsLoadingError,
} = useWalletsQuery()

const isConflict = (error: unknown) => error instanceof ResponseError && error.status === 409

const queryClient = useQueryClient()

const { mutate, isPending, isError, error } = useMutation({
  mutationFn: async () => {
    const json = {
      occurredAt: fromDateTimeLocal(occurredAt.value),
      kind: kind.value,
      amount: Number(amount.value),
      pointAmount: kind.value === 'expense' ? Number(pointAmount.value) : 0,
      categoryId: categoryId.value,
      walletId: walletId.value,
      memo: memo.value,
    }
    const res = transaction
      ? await api.finances.transactions[':id'].$put({ param: { id: String(transaction.id) }, json })
      : await api.finances.transactions.$post({ json })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/transactions failed: ${res.status}`, res.status)
    }
  },
  // Waits for the list to be fetched again before closing, so that FinancesView doesn't focus a menu button that the
  // fetch then replaces or removes, which would leave focus on the body
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    modal.value?.close()
  },
  // A 404 means the transaction was deleted elsewhere, so the list is fetched again to stop showing it. The fetch is
  // awaited since isPending stays true until onError returns, which keeps the cancel and close buttons disabled.
  // Cancelling before the fetch ends would let FinancesView focus the transaction's menu button that the fetch then
  // removes
  onError: async (mutationError) => {
    if (isNotFound(mutationError)) {
      await queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    }
    // A 409 means the chosen category or wallet was deleted elsewhere, without saying which. The categories and the
    // wallets are fetched again so that TransactionModal shows the deleted one as unknown, and the transactions as
    // well, so that the edit modal opened again doesn't start with the deleted category or wallet, which the server has
    // taken out of the transactions
    if (isConflict(mutationError)) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] }),
      ])
    }
  },
})

const errorKind = computed<TransactionModalErrorKind | undefined>(() => {
  if (!isError.value) {
    return undefined
  }
  if (isNotFound(error.value)) {
    return 'transactionDeleted'
  }
  if (isConflict(error.value)) {
    return 'categoryOrWalletDeleted'
  }
  return 'failed'
})

const preventCloseWhilePending = usePreventCloseWhilePending(isPending)
</script>

<template>
  <TransactionModal
    ref="modal"
    v-model:kind="kind"
    v-model:amount="amount"
    v-model:point-amount="pointAmount"
    v-model:occurred-at="occurredAt"
    v-model:category-id="categoryId"
    v-model:wallet-id="walletId"
    v-model:memo="memo"
    :is-editing="transaction !== undefined"
    :categories="categories"
    :is-categories-pending="isCategoriesPending"
    :is-categories-loading-error="isCategoriesLoadingError"
    :wallets="wallets"
    :is-wallets-pending="isWalletsPending"
    :is-wallets-loading-error="isWalletsLoadingError"
    :is-pending="isPending"
    :error-kind="errorKind"
    @submit="!isPending && mutate()"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  />
</template>
