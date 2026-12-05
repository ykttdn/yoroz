<script setup lang="ts">
import { skipToken, useQuery } from '@tanstack/vue-query'
import { computed, ref, useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'

import { MAX_YEAR, MIN_YEAR } from '../../worker/finances/datetime'
import { api } from '../api'
import CategoriesModal from '../components/CategoriesModal.vue'
import ClampedText from '../components/ClampedText.vue'
import DeleteTransactionModal from '../components/DeleteTransactionModal.vue'
import TransactionModal from '../components/TransactionModal.vue'
import { useCategoriesQuery } from '../composables/useCategoriesQuery'
import {
  currentYearMonth,
  formatDay,
  formatTime,
  formatYearMonth,
  isListableYearMonth,
  shiftYearMonth,
} from '../finances/datetime'
import type { Transaction } from '../types'

const route = useRoute()

const isManagingCategories = ref(false)
const isAddingTransaction = ref(false)
const transactionToEdit = ref<Transaction>()
const transactionToDelete = ref<Transaction>()

const addButton = useTemplateRef('addButton')

const menuButtonId = (transaction: Transaction) => `transaction-${transaction.id}-menu-button`

// showModal closes the menu, so the dialog could not give focus back to the menu item it was opened from and would
// leave it on the body. Focusing the menu's button before showModal makes the dialog give focus back to that button
// instead
const focusMenuButton = (transaction: Transaction) => document.getElementById(menuButtonId(transaction))?.focus()

// Fetching the month again while a modal is open replaces the transaction's row when its day changed and removes it
// when it left the month or was deleted, so the menu button the dialog gave focus back to may no longer be in the
// page, leaving focus on the body. The row's current menu button, or the add button when the row is gone, takes focus
// instead
const closeTransactionMenuModal = (transaction: Transaction) => {
  transactionToEdit.value = undefined
  transactionToDelete.value = undefined
  const focusTarget = document.getElementById(menuButtonId(transaction)) ?? addButton.value
  focusTarget?.focus()
}

const yearMonth = computed(() => {
  const { month } = route.query
  if (month === undefined) {
    return currentYearMonth()
  }
  return isListableYearMonth(month) ? month : undefined
})

const linkedYearMonth = (delta: number) => {
  if (yearMonth.value === undefined) {
    return undefined
  }
  const shifted = shiftYearMonth(yearMonth.value, delta)
  return isListableYearMonth(shifted) ? shifted : undefined
}
const previousYearMonth = computed(() => linkedYearMonth(-1))
const nextYearMonth = computed(() => linkedYearMonth(1))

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

// The names are looked up from the categories rather than returned with the transactions, so that renaming a category
// in CategoriesModal, which fetches only the categories again, changes the names in the list as well
const { data: categories, isLoadingError: isCategoriesLoadingError } = useCategoriesQuery()
const categoryNamesById = computed(() =>
  new Map((categories.value ?? []).map(category => [category.id, category.name])))

// Each transaction is matched only against the group added last, not every group so far, since the API returns the
// transactions newest first and a day's transactions are always next to each other
const transactionsByDay = computed(() =>
  (transactions.value ?? []).reduce<{ heading: string, transactions: Transaction[] }[]>(
    (groups, transaction) => {
      const heading = formatDay(transaction.occurredAt)
      const lastGroup = groups.at(-1)
      if (lastGroup?.heading === heading) {
        lastGroup.transactions.push(transaction)
      } else {
        groups.push({ heading, transactions: [transaction] })
      }
      return groups
    },
    [],
  ))

// A transaction's category is missing from categoryNamesById while useCategoriesQuery loads or after it fails to load.
// The name is left empty instead of 未分類, so that such a transaction isn't shown as one without a category
const categoryNameOf = ({ categoryId }: Transaction) =>
  categoryId === null ? '未分類' : (categoryNamesById.value.get(categoryId) ?? '')

const signedAmountOf = ({ kind, amount }: Transaction) => kind === 'expense' ? -amount : amount

const netAmountOf = (transactionsToSum: Transaction[]) =>
  transactionsToSum.reduce((sum, transaction) => sum + signedAmountOf(transaction), 0)

const monthTotals = computed(() => {
  const totalAmountOf = (kind: Transaction['kind']) =>
    (transactions.value ?? [])
      .filter(transaction => transaction.kind === kind)
      .reduce((sum, transaction) => sum + transaction.amount, 0)
  return {
    income: totalAmountOf('income'),
    expense: totalAmountOf('expense'),
    net: netAmountOf(transactions.value ?? []),
  }
})

// The sign tells income from expenses, so the amount doesn't rely on its color alone. Intl.NumberFormat writes a
// hyphen-minus for a negative number, so the sign is added here to write the minus sign U+2212 instead
const amountFormat = new Intl.NumberFormat('ja-JP')
const formatSignedAmount = (signedAmount: number) => {
  const digits = amountFormat.format(Math.abs(signedAmount))
  if (signedAmount > 0) {
    return `+${digits}`
  }
  if (signedAmount < 0) {
    return `−${digits}`
  }
  return digits
}
const formatAmount = (transaction: Transaction) => formatSignedAmount(signedAmountOf(transaction))

const menuButtonLabel = (transaction: Transaction) =>
  `${formatDay(transaction.occurredAt)} ${formatTime(transaction.occurredAt)} ${formatAmount(transaction)}円の操作`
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
      <nav
        v-if="yearMonth !== undefined"
        aria-label="月の切り替え"
        class="flex items-center justify-between rounded-[14px] bg-slate-200 p-1"
      >
        <RouterLink
          v-if="previousYearMonth"
          :to="{ query: { month: previousYearMonth } }"
          class="flex size-11 items-center justify-center rounded-[10px] bg-white hover:bg-slate-100"
          aria-label="前の月"
        >
          <svg
            class="size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </RouterLink>
        <button
          v-else
          type="button"
          class="flex size-11 items-center justify-center rounded-[10px] text-slate-400"
          aria-label="前の月"
          disabled
        >
          <svg
            class="size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <h2 class="font-semibold">
          {{ formatYearMonth(yearMonth) }}
        </h2>
        <RouterLink
          v-if="nextYearMonth"
          :to="{ query: { month: nextYearMonth } }"
          class="flex size-11 items-center justify-center rounded-[10px] bg-white hover:bg-slate-100"
          aria-label="次の月"
        >
          <svg
            class="size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </RouterLink>
        <button
          v-else
          type="button"
          class="flex size-11 items-center justify-center rounded-[10px] text-slate-400"
          aria-label="次の月"
          disabled
        >
          <svg
            class="size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      </nav>
      <!-- @xs:grid-cols-2 puts the income and the expenses side by side only when the column is wide enough, so that a
           seven-digit total in the narrow column on wide screens keeps 円 on its line -->
      <dl
        v-if="!isError && transactionsByDay.length > 0"
        class="grid grid-cols-1 gap-3 rounded-[18px] bg-sky-50 p-5 tabular-nums md:bg-white @xs:grid-cols-2"
      >
        <div class="col-span-full mb-1 border-b border-slate-200 pb-4">
          <dt class="text-[13px] text-slate-600">
            収支
          </dt>
          <dd class="mt-1 text-[34px] leading-tight font-semibold tracking-[-0.02em] md:text-[32px]">
            {{ formatSignedAmount(monthTotals.net) }}<span class="ml-0.75 text-base font-medium text-slate-600">円</span>
          </dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-xs text-slate-600">
            収入
          </dt>
          <dd class="text-[17px] font-semibold text-blue-600">
            {{ formatSignedAmount(monthTotals.income) }}<span class="ml-0.5 text-xs font-medium">円</span>
          </dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-xs text-slate-600">
            支出
          </dt>
          <dd class="text-[17px] font-semibold">
            {{ formatSignedAmount(-monthTotals.expense) }}<span class="ml-0.5 text-xs font-medium text-slate-600">円</span>
          </dd>
        </div>
      </dl>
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
          v-else-if="transactionsByDay.length === 0"
          class="text-center text-slate-600"
        >
          この月の明細はありません。
        </p>
        <!-- [&_button]:scroll-mb-26 makes focusing a button in the list scroll it above the add button fixed to the
             bottom of narrow screens, so that the add button doesn't cover the focused button -->
        <div
          v-else
          class="border-b border-slate-200 tabular-nums md:border-b-0 [&_button]:scroll-mb-26 md:[&_button]:scroll-mb-0"
        >
          <section
            v-for="group in transactionsByDay"
            :key="group.heading"
          >
            <div class="flex items-baseline justify-between bg-sky-50 px-5 py-2 text-[13px] text-slate-600 md:rounded-[10px] md:px-4 md:py-2.5">
              <h3 class="font-semibold">
                {{ group.heading }}
              </h3>
              <span><span class="sr-only">この日の収支</span>{{ formatSignedAmount(netAmountOf(group.transactions)) }}</span>
            </div>
            <ul class="divide-y divide-slate-200 md:mb-2">
              <li
                v-for="transaction in group.transactions"
                :key="transaction.id"
                class="flex min-h-16 items-center gap-3 py-2.5 pr-2 pl-5 md:min-h-15 md:gap-3.5 md:py-2 md:pr-1 md:pl-4"
              >
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <ClampedText
                    v-if="transaction.memo"
                    :text="transaction.memo"
                    class="min-w-0 text-[15px] leading-5.5 font-medium"
                  />
                  <div class="flex min-w-0 gap-1 text-xs text-slate-600 md:text-[13px]">
                    <span class="shrink-0">{{ formatTime(transaction.occurredAt) }}</span>
                    <span
                      v-if="categoryNameOf(transaction)"
                      aria-hidden="true"
                    >·</span>
                    <span class="truncate">{{ categoryNameOf(transaction) }}</span>
                  </div>
                </div>
                <span
                  class="shrink-0 text-base font-semibold md:min-w-26 md:text-right"
                  :class="{ 'text-blue-600': transaction.kind === 'income' }"
                >{{ formatAmount(transaction) }}<span
                  class="ml-0.5 text-xs font-medium"
                  :class="{ 'text-slate-600': transaction.kind === 'expense' }"
                >円</span></span>
                <!-- popover closes the menu on an outside click and on Escape, so that the menu needs no listeners of
                     its own to close it -->
                <button
                  :id="menuButtonId(transaction)"
                  type="button"
                  class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                  :aria-label="menuButtonLabel(transaction)"
                  :popovertarget="`transaction-${transaction.id}-menu`"
                  :style="`anchor-name: --transaction-${transaction.id}-menu`"
                >
                  <svg
                    class="size-4.5"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle
                      cx="12"
                      cy="5"
                      r="1.7"
                    />
                    <circle
                      cx="12"
                      cy="12"
                      r="1.7"
                    />
                    <circle
                      cx="12"
                      cy="19"
                      r="1.7"
                    />
                  </svg>
                </button>
                <!-- flip-block opens the menu above its button when there is no room below, so that the menu of a row
                     near the bottom of the screen is within reach -->
                <ul
                  :id="`transaction-${transaction.id}-menu`"
                  popover
                  class="menu dropdown dropdown-end w-32 rounded-box border border-slate-200 bg-base-100 shadow-lg shadow-slate-900/20 [position-try-fallbacks:flip-block]"
                  :style="`position-anchor: --transaction-${transaction.id}-menu`"
                >
                  <li>
                    <button
                      type="button"
                      @click="focusMenuButton(transaction); transactionToEdit = transaction"
                    >
                      編集
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      class="text-error"
                      @click="focusMenuButton(transaction); transactionToDelete = transaction"
                    >
                      削除
                    </button>
                  </li>
                </ul>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </div>
  </div>
</template>
