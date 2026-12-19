<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { nextTick, onMounted, useTemplateRef } from 'vue'

import { api, ResponseError } from '../api'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import { formatDay, formatTime } from '../finances/datetime'
import type { Transaction } from '../types'

const { transaction } = defineProps<{ transaction: Transaction }>()

const emit = defineEmits<{ close: [] }>()

const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value?.showModal())

const cancelButton = useTemplateRef('cancelButton')

const queryClient = useQueryClient()

const { mutate, isPending, isError } = useMutation({
  mutationFn: async () => {
    const res = await api.finances.transactions[':id'].$delete({ param: { id: String(transaction.id) } })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/transactions failed: ${res.status}`, res.status)
    }
  },
  // Waits for the list to be fetched again before closing, so that FinancesView doesn't focus a menu button that the
  // fetch then removes, which would leave focus on the body
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    dialog.value?.close()
  },
  onError: () => {
    focusCancelButtonOnceSettled()
  },
})

// Disabling the delete button while pending leaves focus on the body. onError runs before isPending turns false,
// while the cancel button is still disabled, and the button takes focus only once the render that follows enables it
const focusCancelButtonOnceSettled = async () => {
  await until(isPending).toBe(false)
  await nextTick()
  cancelButton.value?.focus()
}

const preventCloseWhilePending = usePreventCloseWhilePending(isPending)

const amountFormat = new Intl.NumberFormat('ja-JP')
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom open:bg-slate-900/40 md:modal-middle"
    aria-labelledby="delete-transaction-modal-title"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  >
    <div
      class="modal-box flex flex-col gap-5 rounded-t-3xl px-5 pt-2 pb-7 shadow-xl shadow-slate-900/20 md:max-w-130 md:rounded-[20px] md:px-7 md:pt-6"
    >
      <span
        aria-hidden="true"
        class="h-1 w-10 self-center rounded-full bg-slate-300 md:hidden"
      />
      <h2
        id="delete-transaction-modal-title"
        class="text-lg font-bold md:text-xl"
      >
        明細を削除しますか？
      </h2>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px] tabular-nums">
        <dt class="text-slate-600">
          日時
        </dt>
        <dd>{{ formatDay(transaction.occurredAt) }} {{ formatTime(transaction.occurredAt) }}</dd>
        <dt class="text-slate-600">
          {{ transaction.kind === 'expense' ? '支出' : '収入' }}
        </dt>
        <dd>{{ amountFormat.format(transaction.amount) }}円</dd>
        <template v-if="transaction.memo">
          <dt class="text-slate-600">
            メモ
          </dt>
          <dd class="line-clamp-3 wrap-break-word whitespace-pre-line">
            {{ transaction.memo }}
          </dd>
        </template>
      </dl>
      <p
        v-if="isError"
        role="alert"
        class="alert alert-soft alert-error"
      >
        削除できませんでした。
      </p>
      <div class="mt-1 grid grid-cols-[1fr_2fr] gap-2.5 md:flex md:justify-end">
        <button
          ref="cancelButton"
          type="button"
          class="btn h-13 rounded-[14px] border-0 bg-slate-100 text-[15px] font-medium shadow-none hover:bg-slate-200 md:h-11 md:rounded-xl md:px-5"
          :disabled="isPending"
          @click="dialog?.close()"
        >
          キャンセル
        </button>
        <button
          type="button"
          class="btn h-13 rounded-[14px] text-base shadow-none btn-error md:h-11 md:min-w-30 md:rounded-xl md:px-6 md:text-[15px]"
          :disabled="isPending"
          @click="mutate()"
        >
          <span
            v-if="isPending"
            class="loading loading-spinner"
          />
          削除
        </button>
      </div>
    </div>
  </dialog>
</template>
