<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { api, isNotFound, ResponseError } from '../api'
import TransactionModal, { type TransactionModalErrorKind } from '../components/TransactionModal.vue'
import { CATEGORIES_QUERY_KEY, useCategoriesQuery } from '../composables/useCategoriesQuery'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import { fromDateTimeLocal, toDateTimeLocal } from '../finances/datetime'
import type { Transaction } from '../types'

// Edits the transaction when one is given, and adds a new one when none is given
const { transaction = undefined } = defineProps<{ transaction?: Transaction }>()

const emit = defineEmits<{ close: [] }>()

const modal = useTemplateRef('modal')

const kind = ref<Transaction['kind']>(transaction?.kind ?? 'expense')
const amount = ref<number | ''>(transaction?.amount ?? '')
const occurredAt = ref(toDateTimeLocal(transaction ? new Date(transaction.occurredAt) : new Date()))
const categoryId = ref(transaction?.categoryId ?? null)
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

const isConflict = (error: unknown) => error instanceof ResponseError && error.status === 409

const queryClient = useQueryClient()

const { mutate, isPending, isError, error } = useMutation({
  mutationFn: async () => {
    const json = {
      occurredAt: fromDateTimeLocal(occurredAt.value),
      kind: kind.value,
      amount: Number(amount.value),
      categoryId: categoryId.value,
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
  // awaited since isPending stays true until onError returns, which keeps the buttons disabled. Cancelling before the
  // fetch ends would let FinancesView focus the transaction's menu button that the fetch then removes
  onError: async (mutationError) => {
    if (isNotFound(mutationError)) {
      await queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    }
    // A 409 means the chosen category was deleted elsewhere, so the transaction goes back to no category so that saving
    // again succeeds. The categories are fetched again to stop offering the deleted one, and the transactions as well,
    // so that the edit modal opened again doesn't start with the deleted category, which the server has taken out of
    // the transactions
    if (isConflict(mutationError)) {
      categoryId.value = null
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] }),
      ])
    }
    // Moves focus only when it fell out of the form along with the disabled submit button. (When the form was
    // submitted with Enter, focus stays in the form, since the input that has it is never disabled.)
    // focusSubmitButtonOnceSettled isn't awaited, since it waits for isPending, which turns false only once onError
    // returns
    if (!modal.value?.containsFocus()) {
      focusSubmitButtonOnceSettled()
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
    return 'categoryDeleted'
  }
  return 'failed'
})

// onError runs before isPending turns false, while the submit button is still disabled, and the button takes focus
// only once the render that follows enables it
const focusSubmitButtonOnceSettled = async () => {
  await until(isPending).toBe(false)
  await nextTick()
  modal.value?.focusSubmitButton()
}

const preventCloseWhilePending = usePreventCloseWhilePending(isPending)
</script>

<template>
  <TransactionModal
    ref="modal"
    v-model:kind="kind"
    v-model:amount="amount"
    v-model:occurred-at="occurredAt"
    v-model:category-id="categoryId"
    v-model:memo="memo"
    :is-editing="transaction !== undefined"
    :categories="categories"
    :is-categories-pending="isCategoriesPending"
    :is-categories-loading-error="isCategoriesLoadingError"
    :is-pending="isPending"
    :error-kind="errorKind"
    @submit="mutate()"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  />
</template>
