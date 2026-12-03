<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import { MAX_AMOUNT, MAX_MEMO_LENGTH } from '../../worker/finances/limits'
import { api, isNotFound, ResponseError } from '../api'
import { CATEGORIES_QUERY_KEY, useCategoriesQuery } from '../composables/useCategoriesQuery'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import { fromDateTimeLocal, MAX_DATE_TIME_LOCAL, MIN_DATE_TIME_LOCAL, toDateTimeLocal } from '../finances/datetime'
import type { Transaction } from '../types'

// Edits the transaction when one is given, and adds a new one otherwise
const { transaction = undefined } = defineProps<{ transaction?: Transaction }>()

const emit = defineEmits<{ close: [] }>()

const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value?.showModal())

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
    class="modal"
    aria-labelledby="transaction-modal-title"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  >
    <form
      class="modal-box flex flex-col gap-4"
      @submit.prevent="mutate()"
    >
      <h2
        id="transaction-modal-title"
        class="text-lg font-bold"
      >
        {{ transaction ? '明細を編集' : '明細を追加' }}
      </h2>
      <div class="fieldset">
        <!-- The legend and the buttons aren't items of the outer grid, so they get none of its gap and the padding
             adds the same space -->
        <fieldset class="pt-1.5">
          <legend class="fieldset-legend">
            収支
          </legend>
          <div class="join">
            <input
              v-model="kind"
              type="radio"
              name="kind"
              value="expense"
              class="btn join-item"
              aria-label="支出"
            >
            <input
              v-model="kind"
              type="radio"
              name="kind"
              value="income"
              class="btn join-item"
              aria-label="収入"
            >
          </div>
        </fieldset>
        <label
          for="transaction-amount"
          class="fieldset-legend"
        >金額（円）</label>
        <input
          id="transaction-amount"
          v-model="amount"
          type="number"
          inputmode="numeric"
          min="1"
          :max="MAX_AMOUNT"
          step="1"
          required
          class="input w-full"
        >
        <label
          for="transaction-occurred-at"
          class="fieldset-legend"
        >日時</label>
        <input
          id="transaction-occurred-at"
          v-model="occurredAt"
          type="datetime-local"
          :min="MIN_DATE_TIME_LOCAL"
          :max="MAX_DATE_TIME_LOCAL"
          required
          class="input w-full"
        >
        <label
          for="transaction-category"
          class="fieldset-legend"
        >カテゴリ</label>
        <select
          id="transaction-category"
          v-model="categoryId"
          class="select w-full [&::picker(select)]:border-base-content/20"
        >
          <option :value="null">
            未分類
          </option>
          <option
            v-for="category in categoriesOfKind"
            :key="category.id"
            :value="category.id"
          >
            {{ category.name }}
          </option>
          <!-- Adds a disabled option holding categoryId so that the select doesn't show blank while the chosen category
               isn't in the list: before the categories arrive, when fetching them failed, or after it was deleted
               elsewhere -->
          <option
            v-if="!isChosenCategoryListed"
            :value="categoryId"
            disabled
          >
            <template v-if="isCategoriesPending">
              読み込み中…
            </template>
            <template v-else-if="isCategoriesLoadingError">
              選択中のカテゴリ
            </template>
            <template v-else>
              不明なカテゴリ
            </template>
          </option>
        </select>
        <p
          v-if="isCategoriesLoadingError"
          class="label text-error"
        >
          カテゴリを読み込めませんでした。
        </p>
        <label
          for="transaction-memo"
          class="fieldset-legend"
        >メモ</label>
        <textarea
          id="transaction-memo"
          ref="memoTextarea"
          v-model="memo"
          class="textarea w-full"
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
      <div class="modal-action justify-between">
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="isPending"
          @click="dialog?.close()"
        >
          キャンセル
        </button>
        <button
          ref="submitButton"
          type="submit"
          class="btn btn-primary"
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
