<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import ellipsisVerticalIconUrl from '../assets/icons/ellipsis-vertical.svg?no-inline'
import { amountFormat, formatSignedAmount, signedAmountOf } from '../finances/amount'
import { formatDay, formatTime } from '../finances/datetime'
import { transactionMenuButtonId } from '../finances/transactionMenu'
import type { Transaction } from '../types'
import ClampedText from './ClampedText.vue'

const props = defineProps<{
  transaction: Transaction
  categoryName: string
  categoryEmoji: string | null
  walletName: string
}>()

const emit = defineEmits<{ edit: [], delete: [] }>()

// FinancesView opens a modal on edit and delete, and showModal closes the menu along with the menu item the modal was
// opened from. The menu items focus menuButton before emitting, so that the dialog gives focus back to menuButton
// rather than to the body when it closes
const menuButton = useTemplateRef('menuButton')

const menuId = computed(() => `transaction-${props.transaction.id}-menu`)

const formattedAmount = computed(() => formatSignedAmount(signedAmountOf(props.transaction)))

const menuButtonLabel = computed(() => {
  const { occurredAt } = props.transaction
  return `${formatDay(occurredAt)} ${formatTime(occurredAt)} ${formattedAmount.value}円の操作`
})
</script>

<template>
  <li class="flex min-h-16 items-center gap-3 py-2.5 pr-2 pl-5 md:min-h-15 md:gap-3.5 md:py-2 md:pr-1 md:pl-4">
    <div
      aria-hidden="true"
      class="flex size-9 shrink-0 items-center justify-center rounded-[10px] text-xl leading-none md:size-8.5 md:text-[19px]"
      :class="{ 'bg-slate-100': categoryEmoji }"
    >
      {{ categoryEmoji }}
    </div>
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      <ClampedText
        v-if="transaction.memo"
        :text="transaction.memo"
        class="min-w-0 text-[15px] leading-5.5 font-medium"
      />
      <div class="grid grid-flow-col justify-start gap-1 text-xs text-slate-600 md:text-[13px]">
        <span>{{ formatTime(transaction.occurredAt) }}</span>
        <span
          v-if="categoryName"
          aria-hidden="true"
        >·</span>
        <span class="truncate">{{ categoryName }}</span>
        <template v-if="walletName">
          <span aria-hidden="true">·</span>
          <span class="truncate">{{ walletName }}</span>
        </template>
      </div>
    </div>
    <div class="flex shrink-0 flex-col items-end md:min-w-26">
      <span
        class="text-base font-semibold"
        :class="{ 'text-blue-600': transaction.kind === 'income' }"
      >{{ formattedAmount }}<span
        class="ml-0.5 text-xs font-medium"
        :class="{ 'text-slate-600': transaction.kind === 'expense' }"
      >円</span></span>
      <span
        v-if="transaction.pointAmount > 0"
        class="text-xs text-slate-600"
      >ポイント利用 {{ amountFormat.format(transaction.pointAmount) }}円</span>
    </div>
    <!-- popover closes the menu on an outside click and on Escape, so that the menu needs no listeners of its own to
         close it -->
    <button
      :id="transactionMenuButtonId(transaction)"
      ref="menuButton"
      type="button"
      class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
      :aria-label="menuButtonLabel"
      :popovertarget="menuId"
      :style="`anchor-name: --${menuId}`"
    >
      <svg
        class="size-4.5"
        aria-hidden="true"
      >
        <use :href="`${ellipsisVerticalIconUrl}#icon`" />
      </svg>
    </button>
    <!-- flip-block opens the menu above its button when there is no room below, so that the menu of a row near the
         bottom of the screen is within reach -->
    <ul
      :id="menuId"
      popover
      class="menu dropdown dropdown-end w-32 rounded-box border border-slate-200 bg-base-100 shadow-lg shadow-slate-900/20 [position-try-fallbacks:flip-block]"
      :style="`position-anchor: --${menuId}`"
    >
      <li>
        <button
          type="button"
          @click="menuButton?.focus(); emit('edit')"
        >
          編集
        </button>
      </li>
      <li>
        <button
          type="button"
          class="text-error"
          @click="menuButton?.focus(); emit('delete')"
        >
          削除
        </button>
      </li>
    </ul>
  </li>
</template>
