<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import { MAX_AMOUNT, MAX_MEMO_LENGTH } from '../../worker/finances/limits'
import { api, isNotFound, ResponseError } from '../api'
import check2IconUrl from '../assets/icons/check-2.svg?no-inline'
import close18IconUrl from '../assets/icons/close-1.8.svg?no-inline'
import { CATEGORIES_QUERY_KEY, useCategoriesQuery } from '../composables/useCategoriesQuery'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import { fromDateTimeLocal, MAX_DATE_TIME_LOCAL, MIN_DATE_TIME_LOCAL, toDateTimeLocal } from '../finances/datetime'
import type { Transaction } from '../types'

// Edits the transaction when one is given, and adds a new one otherwise
const { transaction = undefined } = defineProps<{ transaction?: Transaction }>()

const emit = defineEmits<{ close: [] }>()

const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value?.showModal())

const kindChoices = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '収入' },
] as const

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

const categoriesOfKind = computed(() =>
  (categories.value ?? []).filter(category => category.kind === kind.value))

const isChosenCategoryListed = computed(() =>
  categoryId.value === null || categoriesOfKind.value.some(category => category.id === categoryId.value))

const categoryChoices = computed(() => {
  const choices = [
    { id: null, label: '未分類', emoji: null, isDisabled: false },
    ...categoriesOfKind.value.map(category =>
      ({ id: category.id, label: category.name, emoji: category.emoji, isDisabled: false })),
  ]
  if (!isChosenCategoryListed.value) {
    const label = isCategoriesPending.value
      ? '読み込み中…'
      : isCategoriesLoadingError.value ? '選択中のカテゴリ' : '不明なカテゴリ'
    choices.push({ id: categoryId.value, label, emoji: null, isDisabled: true })
  }
  return choices
})

const memoTextarea = useTemplateRef('memoTextarea')

watch(memo, () => {
  memoTextarea.value?.setCustomValidity(
    memo.value.length > MAX_MEMO_LENGTH ? `${MAX_MEMO_LENGTH}文字以内で入力してください` : '',
  )
})

const submitButton = useTemplateRef('submitButton')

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
    dialog.value?.close()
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
    // Moves focus only when it fell out of the dialog along with the disabled submit button. (When the form was
    // submitted with Enter, focus stays in the dialog, since the input that has it is never disabled.)
    // focusSubmitButtonOnceSettled isn't awaited, since it waits for isPending, which turns false only once onError
    // returns
    if (!dialog.value?.contains(document.activeElement)) {
      focusSubmitButtonOnceSettled()
    }
  },
})

// onError runs before isPending turns false, while the submit button is still disabled, and the button takes focus
// only once the render that follows enables it
const focusSubmitButtonOnceSettled = async () => {
  await until(isPending).toBe(false)
  await nextTick()
  submitButton.value?.focus()
}

const preventCloseWhilePending = usePreventCloseWhilePending(isPending)
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom open:bg-slate-900/40 md:modal-middle"
    aria-labelledby="transaction-modal-title"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  >
    <form
      class="modal-box flex flex-col gap-5 rounded-t-3xl px-5 pt-2 pb-7 shadow-xl shadow-slate-900/20 md:max-w-130 md:rounded-[20px] md:px-7 md:pt-6"
      @submit.prevent="mutate()"
    >
      <span
        aria-hidden="true"
        class="h-1 w-10 self-center rounded-full bg-slate-300 md:hidden"
      />
      <div class="-mt-1 flex items-center justify-between md:mt-0">
        <h2
          id="transaction-modal-title"
          class="text-lg font-bold md:text-xl"
        >
          {{ transaction ? '明細を編集' : '明細を追加' }}
        </h2>
        <button
          type="button"
          class="-mr-2.5 flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="閉じる"
          :disabled="isPending"
          @click="dialog?.close()"
        >
          <svg
            class="size-5"
            aria-hidden="true"
          >
            <use :href="`${close18IconUrl}#icon`" />
          </svg>
        </button>
      </div>
      <fieldset class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <legend class="sr-only">
          収支
        </legend>
        <label
          v-for="kindChoice in kindChoices"
          :key="kindChoice.value"
          class="flex h-11 cursor-pointer items-center justify-center rounded-[9px] text-sm font-medium text-slate-600 has-checked:bg-white has-checked:font-semibold has-checked:text-slate-900 has-focus-visible:outline-2 has-focus-visible:outline-blue-600"
        >
          <input
            v-model="kind"
            type="radio"
            name="kind"
            :value="kindChoice.value"
            :autofocus="kindChoice.value === kind"
            class="sr-only"
          >
          {{ kindChoice.label }}
        </label>
      </fieldset>
      <div class="flex flex-col gap-5 md:grid md:grid-cols-2 md:gap-4">
        <div class="flex min-w-0 flex-col gap-1.5">
          <label
            for="transaction-amount"
            class="text-[13px] font-medium text-slate-600"
          >金額</label>
          <div
            class="flex items-baseline gap-1.5 border-b-2 border-blue-600 pb-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-slate-900 md:h-12 md:items-center md:rounded-xl md:border-2 md:px-3.5 md:pb-0"
          >
            <input
              id="transaction-amount"
              v-model="amount"
              type="number"
              inputmode="numeric"
              min="1"
              :max="MAX_AMOUNT"
              step="1"
              required
              class="min-w-0 flex-1 [appearance:textfield] bg-transparent text-4xl font-semibold tracking-[-0.02em] tabular-nums outline-none md:text-right md:text-xl md:tracking-normal [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            >
            <span
              aria-hidden="true"
              class="text-lg font-medium text-slate-600 md:text-[15px] md:font-normal"
            >円</span>
          </div>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5">
          <label
            for="transaction-occurred-at"
            class="text-[13px] font-medium text-slate-600"
          >日時</label>
          <input
            id="transaction-occurred-at"
            v-model="occurredAt"
            type="datetime-local"
            :min="MIN_DATE_TIME_LOCAL"
            :max="MAX_DATE_TIME_LOCAL"
            required
            class="input w-full border-slate-300 text-[15px] tabular-nums"
          >
        </div>
      </div>
      <fieldset
        id="transaction-category"
        class="flex flex-col gap-2"
      >
        <legend class="mb-2 text-[13px] font-medium text-slate-600">
          カテゴリ
        </legend>
        <div class="flex flex-wrap gap-2">
          <label
            v-for="choice in categoryChoices"
            :key="String(choice.id)"
            class="group flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-[22px] border border-slate-300 px-3.5 py-2 text-sm has-checked:border-blue-600 has-checked:bg-blue-100 has-checked:pl-3 has-checked:font-semibold has-checked:text-blue-700 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-blue-600 has-disabled:cursor-default"
          >
            <input
              v-model="categoryId"
              type="radio"
              name="category"
              :value="choice.id"
              :disabled="choice.isDisabled"
              class="sr-only"
            >
            <svg
              class="hidden size-4 shrink-0 group-has-checked:block"
              aria-hidden="true"
            >
              <use :href="`${check2IconUrl}#icon`" />
            </svg>
            <span
              v-if="choice.emoji"
              aria-hidden="true"
              class="text-[15px] leading-none"
            >{{ choice.emoji }}</span>
            <span class="min-w-0">{{ choice.label }}</span>
          </label>
        </div>
        <p
          v-if="isCategoriesLoadingError"
          class="text-sm text-error"
        >
          カテゴリを読み込めませんでした。
        </p>
      </fieldset>
      <div class="flex flex-col gap-1.5">
        <label
          for="transaction-memo"
          class="text-[13px] font-medium text-slate-600"
        >メモ</label>
        <textarea
          id="transaction-memo"
          ref="memoTextarea"
          v-model="memo"
          rows="2"
          class="textarea min-h-0 w-full border-slate-300 px-3.5 py-3 text-[15px] leading-normal"
        />
      </div>
      <p
        v-if="isError"
        role="alert"
        class="alert alert-soft alert-error"
      >
        <template v-if="isNotFound(error)">
          この明細はすでに削除されています。
        </template>
        <template v-else-if="isConflict(error)">
          選んだカテゴリはすでに削除されています。
        </template>
        <template v-else>
          {{ transaction ? '保存できませんでした。' : '登録できませんでした。' }}
        </template>
      </p>
      <div class="mt-1 grid grid-cols-[1fr_2fr] gap-2.5 md:flex md:justify-end">
        <button
          type="button"
          class="btn h-13 rounded-[14px] border-0 bg-slate-100 text-[15px] font-medium shadow-none hover:bg-slate-200 md:h-11 md:rounded-xl md:px-5"
          :disabled="isPending"
          @click="dialog?.close()"
        >
          キャンセル
        </button>
        <button
          ref="submitButton"
          type="submit"
          class="btn h-13 rounded-[14px] text-base shadow-none btn-primary md:h-11 md:min-w-30 md:rounded-xl md:px-6 md:text-[15px]"
          :disabled="isPending"
        >
          <span
            v-if="isPending"
            class="loading loading-spinner"
          />
          {{ transaction ? '保存' : '登録' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
