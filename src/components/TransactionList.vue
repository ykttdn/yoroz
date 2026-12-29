<script setup lang="ts">
import { computed } from 'vue'

import { formatSignedAmount, netAmountOf } from '../finances/amount'
import { formatDay } from '../finances/datetime'
import type { Category, Transaction, Wallet } from '../types'
import TransactionListItem from './TransactionListItem.vue'

const props = defineProps<{
  transactions: Transaction[]
  categories: Category[] | undefined
  wallets: Wallet[] | undefined
}>()

const emit = defineEmits<{ edit: [transaction: Transaction], delete: [transaction: Transaction] }>()

const categoriesById = computed(() =>
  new Map((props.categories ?? []).map(category => [category.id, category])))

const categoryNameOf = ({ categoryId }: Transaction) =>
  categoryId === null ? '未分類' : (categoriesById.value.get(categoryId)?.name ?? '')

const categoryEmojiOf = ({ categoryId }: Transaction) =>
  categoryId === null ? null : (categoriesById.value.get(categoryId)?.emoji ?? null)

const walletsById = computed(() => new Map((props.wallets ?? []).map(wallet => [wallet.id, wallet])))

const walletNameOf = ({ walletId }: Transaction) =>
  walletId === null ? '' : (walletsById.value.get(walletId)?.name ?? '')

// Each transaction is matched only against the group added last, not every group so far, since the API returns the
// transactions newest first and a day's transactions are always next to each other
const transactionsByDay = computed(() =>
  props.transactions.reduce<{ heading: string, transactions: Transaction[] }[]>(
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
</script>

<template>
  <!-- [&_button]:scroll-mb-26 makes focusing a button in the list scroll it above the add button fixed to the bottom of
       narrow screens, so that the add button doesn't cover the focused button -->
  <div class="border-b border-slate-200 tabular-nums md:border-b-0 [&_button]:scroll-mb-26 md:[&_button]:scroll-mb-0">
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
        <TransactionListItem
          v-for="transaction in group.transactions"
          :key="transaction.id"
          :transaction="transaction"
          :category-name="categoryNameOf(transaction)"
          :category-emoji="categoryEmojiOf(transaction)"
          :wallet-name="walletNameOf(transaction)"
          @edit="emit('edit', transaction)"
          @delete="emit('delete', transaction)"
        />
      </ul>
    </section>
  </div>
</template>
