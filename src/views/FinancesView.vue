<script setup lang="ts">
import { skipToken, useQuery } from '@tanstack/vue-query'
import { computed, ref, useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'

import { MAX_YEAR, MIN_YEAR } from '../../worker/finances/datetime'
import { api } from '../api'
import CategoriesModal from '../components/CategoriesModal.vue'
import DeleteTransactionModal from '../components/DeleteTransactionModal.vue'
import MonthNav from '../components/MonthNav.vue'
import MonthTotals from '../components/MonthTotals.vue'
import TransactionList from '../components/TransactionList.vue'
import TransactionModal from '../components/TransactionModal.vue'
import { useCategoriesQuery } from '../composables/useCategoriesQuery'
import { currentYearMonth, isListableYearMonth } from '../finances/datetime'
import { transactionMenuButtonId } from '../finances/transactionMenu'
import type { Transaction } from '../types'

const route = useRoute()

const isManagingCategories = ref(false)
const isAddingTransaction = ref(false)
const transactionToEdit = ref<Transaction>()
const transactionToDelete = ref<Transaction>()

const addButton = useTemplateRef('addButton')

// Fetching the month again while a modal is open replaces the transaction's row when its day changed and removes it
// when it left the month or was deleted, so the menu button the dialog gave focus back to may no longer be in the
// page, leaving focus on the body. The row's current menu button, or the add button when the row is gone, takes focus
// instead
const closeTransactionMenuModal = (transaction: Transaction) => {
  transactionToEdit.value = undefined
  transactionToDelete.value = undefined
  const focusTarget = document.getElementById(transactionMenuButtonId(transaction)) ?? addButton.value
  focusTarget?.focus()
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
</script>

<template>
  <!-- pb-26 keeps the fixed add button on narrow screens from covering the last transaction -->
  <div class="mx-auto flex max-w-280 flex-wrap items-start gap-6 pt-2 pb-26 md:gap-8 md:px-8 md:pt-8 md:pb-12">
    <div class="@container flex min-w-0 basis-full flex-col gap-4 px-5 md:flex-[1_1_280px] md:rounded-[20px] md:bg-sky-50 md:p-5">
      <div class="flex items-center justify-between gap-4">
        <h1 class="text-2xl font-bold tracking-[0.02em] md:text-[28px]">
          <RouterLink
            :to="{ query: {} }"
            class="transition-opacity hover:opacity-70"
          >
            家計簿
          </RouterLink>
        </h1>
        <button
          type="button"
          class="flex h-11 cursor-pointer items-center gap-1.5 rounded-full bg-slate-200 px-3.5 text-sm font-medium hover:bg-slate-300 md:hidden"
          @click="isManagingCategories = true"
        >
          <svg
            class="size-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 12V4h8l10 10-8 8z" />
            <circle
              cx="7.5"
              cy="7.5"
              r="1.5"
            />
          </svg>
          カテゴリ
        </button>
      </div>
      <MonthNav
        v-if="yearMonth !== undefined"
        :year-month="yearMonth"
      />
      <MonthTotals
        v-if="!isError && transactions !== undefined && transactions.length > 0"
        :transactions="transactions"
      />
      <div class="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white px-5 pt-3 pb-7 md:static md:border-t-0 md:bg-transparent md:p-0">
        <button
          ref="addButton"
          type="button"
          class="btn h-13 w-full gap-2 rounded-[14px] text-base shadow-none btn-primary md:h-12 md:rounded-xl md:text-[15px]"
          @click="isAddingTransaction = true"
        >
          <svg
            class="size-5 md:size-4.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          明細を追加
        </button>
      </div>
      <button
        type="button"
        class="hidden h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-200 text-[15px] font-medium hover:bg-slate-300 md:flex"
        @click="isManagingCategories = true"
      >
        <svg
          class="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M3 12V4h8l10 10-8 8z" />
          <circle
            cx="7.5"
            cy="7.5"
            r="1.5"
          />
        </svg>
        カテゴリを管理
      </button>
    </div>
    <CategoriesModal
      v-if="isManagingCategories"
      @close="isManagingCategories = false"
    />
    <TransactionModal
      v-if="isAddingTransaction"
      @close="isAddingTransaction = false"
    />
    <TransactionModal
      v-if="transactionToEdit"
      :transaction="transactionToEdit"
      @close="closeTransactionMenuModal(transactionToEdit!)"
    />
    <DeleteTransactionModal
      v-if="transactionToDelete"
      :transaction="transactionToDelete"
      @close="closeTransactionMenuModal(transactionToDelete!)"
    />
    <div class="flex min-w-0 basis-full flex-col gap-4 md:flex-[999_1_560px]">
      <template v-if="yearMonth === undefined">
        <div
          role="alert"
          class="mx-5 alert alert-soft alert-error md:mx-0"
        >
          <div>
            <p>表示できない月が指定されています。</p>
            <p>{{ MIN_YEAR }}年1月から{{ MAX_YEAR }}年12月までの月を指定してください。</p>
          </div>
        </div>
        <RouterLink
          :to="{ query: {} }"
          class="mx-auto link"
        >
          今月の明細を見る
        </RouterLink>
      </template>
      <template v-else>
        <div class="hidden items-baseline justify-between px-4 pt-5 md:flex">
          <h2 class="font-bold">
            明細
          </h2>
          <span
            v-if="!isPending && !isError"
            class="text-[13px] text-slate-600"
          >{{ transactions?.length }}件</span>
        </div>
        <p
          v-if="isCategoriesLoadingError"
          role="alert"
          class="mx-5 alert alert-soft alert-error md:mx-0"
        >
          カテゴリを読み込めませんでした。
        </p>
        <span
          v-if="isPending"
          role="status"
          aria-label="読み込み中"
          class="loading mx-auto loading-spinner"
        />
        <p
          v-else-if="isError"
          role="alert"
          class="mx-5 alert alert-soft alert-error md:mx-0"
        >
          明細を読み込めませんでした。
        </p>
        <p
          v-else-if="transactions?.length === 0"
          class="text-center text-slate-600"
        >
          この月の明細はありません。
        </p>
        <TransactionList
          v-else-if="transactions !== undefined"
          :transactions="transactions"
          :categories="categories"
          @edit="transactionToEdit = $event"
          @delete="transactionToDelete = $event"
        />
      </template>
    </div>
  </div>
</template>
