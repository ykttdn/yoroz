<script setup lang="ts">
import { skipToken, useQuery } from '@tanstack/vue-query'
import { computed, ref, useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'

import { api } from '../api'
import MonthlyFinances from '../components/MonthlyFinances.vue'
import { useCategoriesQuery } from '../composables/useCategoriesQuery'
import { useWalletsQuery } from '../composables/useWalletsQuery'
import CategoriesModalContainer from '../containers/CategoriesModalContainer.vue'
import DeleteTransactionModalContainer from '../containers/DeleteTransactionModalContainer.vue'
import TransactionModalContainer from '../containers/TransactionModalContainer.vue'
import WalletsModalContainer from '../containers/WalletsModalContainer.vue'
import { currentYearMonth, isListableYearMonth } from '../finances/datetime'
import type { Transaction } from '../types'

const route = useRoute()

const isManagingCategories = ref(false)
const isManagingWallets = ref(false)
const isAddingTransaction = ref(false)
const transactionToEdit = ref<Transaction>()
const transactionToDelete = ref<Transaction>()

const monthlyFinances = useTemplateRef('monthlyFinances')

const closeTransactionMenuModal = (transaction: Transaction) => {
  transactionToEdit.value = undefined
  transactionToDelete.value = undefined
  monthlyFinances.value?.focusAfterModalClose(transaction)
}

const yearMonth = computed(() => {
  const { month } = route.query
  if (month === undefined) {
    return currentYearMonth()
  }
  return isListableYearMonth(month) ? month : undefined
})

const { data: transactions, isPending, isError } = useQuery(() => {
  const month = yearMonth.value
  return {
    queryKey: ['finances', 'transactions', month],
    queryFn: month === undefined
      ? skipToken
      : async ({ signal }) => {
        const res = await api.finances.transactions.$get({ query: { month } }, { init: { signal } })
        if (!res.ok) {
          throw new Error(`/api/finances/transactions failed: ${res.status}`)
        }
        return res.json()
      },
  }
})

const { data: categories, isLoadingError: isCategoriesLoadingError } = useCategoriesQuery()

const { data: wallets, isLoadingError: isWalletsLoadingError } = useWalletsQuery()
</script>

<template>
  <MonthlyFinances
    ref="monthlyFinances"
    :year-month="yearMonth"
    :transactions="transactions"
    :is-pending="isPending"
    :is-error="isError"
    :categories="categories"
    :is-categories-loading-error="isCategoriesLoadingError"
    :wallets="wallets"
    :is-wallets-loading-error="isWalletsLoadingError"
    @add="isAddingTransaction = true"
    @manage-categories="isManagingCategories = true"
    @manage-wallets="isManagingWallets = true"
    @edit="transactionToEdit = $event"
    @delete="transactionToDelete = $event"
  />
  <Transition>
    <CategoriesModalContainer
      v-if="isManagingCategories"
      @close="isManagingCategories = false"
    />
  </Transition>
  <Transition>
    <WalletsModalContainer
      v-if="isManagingWallets"
      @close="isManagingWallets = false"
    />
  </Transition>
  <Transition>
    <TransactionModalContainer
      v-if="isAddingTransaction"
      @close="isAddingTransaction = false"
    />
  </Transition>
  <Transition>
    <TransactionModalContainer
      v-if="transactionToEdit"
      :transaction="transactionToEdit"
      @close="closeTransactionMenuModal(transactionToEdit!)"
    />
  </Transition>
  <Transition>
    <DeleteTransactionModalContainer
      v-if="transactionToDelete"
      :transaction="transactionToDelete"
      @close="closeTransactionMenuModal(transactionToDelete!)"
    />
  </Transition>
</template>
