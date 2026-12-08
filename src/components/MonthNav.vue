<script setup lang="ts">
import { computed } from 'vue'

import chevronLeftIconUrl from '../assets/icons/chevron-left.svg?no-inline'
import chevronRightIconUrl from '../assets/icons/chevron-right.svg?no-inline'
import { formatYearMonth, isListableYearMonth, shiftYearMonth } from '../finances/datetime'

const props = defineProps<{ yearMonth: string }>()

const linkedYearMonth = (delta: number) => {
  const shifted = shiftYearMonth(props.yearMonth, delta)
  return isListableYearMonth(shifted) ? shifted : undefined
}
const previousYearMonth = computed(() => linkedYearMonth(-1))
const nextYearMonth = computed(() => linkedYearMonth(1))
</script>

<template>
  <nav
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
        aria-hidden="true"
      >
        <use :href="`${chevronLeftIconUrl}#icon`" />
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
        aria-hidden="true"
      >
        <use :href="`${chevronLeftIconUrl}#icon`" />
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
        aria-hidden="true"
      >
        <use :href="`${chevronRightIconUrl}#icon`" />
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
        aria-hidden="true"
      >
        <use :href="`${chevronRightIconUrl}#icon`" />
      </svg>
    </button>
  </nav>
</template>
