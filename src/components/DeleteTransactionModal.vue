<script setup lang="ts">
import { useTemplateRef } from 'vue'

import { formatDay, formatTime } from '../finances/datetime'
import type { Transaction } from '../types'
import ModalDialog from './ModalDialog.vue'

const { transaction, isPending, isError } = defineProps<{
  transaction: Transaction
  isPending: boolean
  isError: boolean
}>()

const emit = defineEmits<{ confirm: [], cancel: [event: Event], close: [] }>()

const dialog = useTemplateRef('dialog')

const cancelButton = useTemplateRef('cancelButton')

const amountFormat = new Intl.NumberFormat('ja-JP')

defineExpose({
  close: () => dialog.value?.close(),
  focusCancelButton: () => cancelButton.value?.focus(),
})
</script>

<template>
  <ModalDialog
    ref="dialog"
    aria-labelledby="delete-transaction-modal-title"
    @cancel="emit('cancel', $event)"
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
          @click="emit('confirm')"
        >
          <span
            v-if="isPending"
            class="loading loading-spinner"
          />
          削除
        </button>
      </div>
    </div>
  </ModalDialog>
</template>
