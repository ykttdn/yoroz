<script setup lang="ts">
import { computed } from 'vue'

import { amountMinusPointsOf, formatSignedAmount, netAmountOf } from '../finances/amount'
import type { Transaction } from '../types'

const props = defineProps<{ transactions: Transaction[] }>()

const monthTotals = computed(() => {
  const totalAmountOf = (kind: Transaction['kind']) =>
    props.transactions
      .filter(transaction => transaction.kind === kind)
      .reduce((sum, transaction) => sum + amountMinusPointsOf(transaction), 0)
  return {
    income: totalAmountOf('income'),
    expense: totalAmountOf('expense'),
    net: netAmountOf(props.transactions),
  }
})
</script>

<template>
  <!-- @xs:grid-cols-2 puts the income and the expenses side by side only when the nearest @container, the left column
       of FinancesView, is wide enough, so that a seven-digit total keeps 円 on its line when that column is narrow on
       wide screens -->
  <dl class="grid grid-cols-1 gap-3 rounded-[18px] bg-sky-50 p-5 tabular-nums md:bg-white @xs:grid-cols-2">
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
</template>
