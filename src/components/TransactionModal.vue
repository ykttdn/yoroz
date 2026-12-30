<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { MAX_AMOUNT, MAX_MEMO_LENGTH } from '../../worker/finances/limits'
import close18IconUrl from '../assets/icons/close-1.8.svg?no-inline'
import { MAX_DATE_TIME_LOCAL, MIN_DATE_TIME_LOCAL } from '../finances/datetime'
import type { Category, Transaction, Wallet } from '../types'
import ChoiceChips from './ChoiceChips.vue'
import ModalDialog from './ModalDialog.vue'

export type TransactionModalErrorKind = 'transactionDeleted' | 'categoryOrWalletDeleted' | 'failed'

const {
  isEditing,
  categories,
  isCategoriesPending,
  isCategoriesLoadingError,
  wallets,
  isWalletsPending,
  isWalletsLoadingError,
  isPending,
  errorKind,
} = defineProps<{
  isEditing: boolean
  categories: Category[] | undefined
  isCategoriesPending: boolean
  isCategoriesLoadingError: boolean
  wallets: Wallet[] | undefined
  isWalletsPending: boolean
  isWalletsLoadingError: boolean
  isPending: boolean
  errorKind: TransactionModalErrorKind | undefined
}>()

const kind = defineModel<Transaction['kind']>('kind', { required: true })
const amount = defineModel<number | ''>('amount', { required: true })
const pointAmount = defineModel<number | ''>('pointAmount', { required: true })
const occurredAt = defineModel<string>('occurredAt', { required: true })
const categoryId = defineModel<number | null>('categoryId', { required: true })
const walletId = defineModel<number | null>('walletId', { required: true })
const memo = defineModel<string>('memo', { required: true })

const emit = defineEmits<{ submit: [], cancel: [event: Event], close: [] }>()

const dialog = useTemplateRef('dialog')

const kindChoices = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '収入' },
] as const

const isPointAmountInputShown = ref(pointAmount.value !== '')
const pointAmountInput = useTemplateRef('pointAmountInput')

const showPointAmountInput = async () => {
  isPointAmountInputShown.value = true
  await nextTick()
  pointAmountInput.value?.focus()
}

const categoriesOfKind = computed(() =>
  (categories ?? []).filter(category => category.kind === kind.value))

const isChosenCategoryListed = computed(() =>
  categoryId.value === null || categoriesOfKind.value.some(category => category.id === categoryId.value))

const categoryChoices = computed(() => {
  const choices = [
    { id: null, label: '未分類', emoji: null, isDisabled: false },
    ...categoriesOfKind.value.map(category =>
      ({ id: category.id, label: category.name, emoji: category.emoji, isDisabled: false })),
  ]
  if (!isChosenCategoryListed.value) {
    const label = isCategoriesPending
      ? '読み込み中…'
      : isCategoriesLoadingError ? '選択中のカテゴリ' : '不明なカテゴリ'
    choices.push({ id: categoryId.value, label, emoji: null, isDisabled: true })
  }
  return choices
})

const isChosenWalletListed = computed(() =>
  walletId.value === null || (wallets ?? []).some(wallet => wallet.id === walletId.value))

const walletChoices = computed(() => {
  const choices = [
    { id: null, label: '未指定', emoji: null, isDisabled: false },
    ...(wallets ?? []).map(wallet => ({ id: wallet.id, label: wallet.name, emoji: null, isDisabled: false })),
  ]
  if (!isChosenWalletListed.value) {
    const label = isWalletsPending
      ? '読み込み中…'
      : isWalletsLoadingError ? '選択中のお財布' : '不明なお財布'
    choices.push({ id: walletId.value, label, emoji: null, isDisabled: true })
  }
  return choices
})

const memoTextarea = useTemplateRef('memoTextarea')

watch(memo, () => {
  memoTextarea.value?.setCustomValidity(
    memo.value.length > MAX_MEMO_LENGTH ? `${MAX_MEMO_LENGTH}文字以内で入力してください` : '',
  )
})

defineExpose({ close: () => dialog.value?.close() })
</script>

<template>
  <ModalDialog
    ref="dialog"
    aria-labelledby="transaction-modal-title"
    @cancel="emit('cancel', $event)"
    @close="emit('close')"
  >
    <form
      class="modal-box flex flex-col gap-5 rounded-t-3xl px-5 pt-2 pb-7 shadow-xl shadow-slate-900/20 md:max-w-130 md:rounded-[20px] md:px-7 md:pt-6"
      @submit.prevent="emit('submit')"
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
          {{ isEditing ? '明細を編集' : '明細を追加' }}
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
              min="0"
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
          <template v-if="kind === 'expense'">
            <button
              v-if="!isPointAmountInputShown"
              type="button"
              class="flex h-11 cursor-pointer items-center self-start rounded-lg text-[13px] font-medium text-blue-600 hover:underline"
              @click="showPointAmountInput"
            >
              ポイント利用を追加
            </button>
            <template v-else>
              <label
                for="transaction-point-amount"
                class="mt-2 text-[13px] font-medium text-slate-600"
              >ポイント利用</label>
              <div class="input w-full border-slate-300 text-[15px]">
                <input
                  id="transaction-point-amount"
                  ref="pointAmountInput"
                  v-model="pointAmount"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  :max="amount"
                  step="1"
                  class="[appearance:textfield] tabular-nums md:text-right [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                >
                <span
                  aria-hidden="true"
                  class="text-slate-600"
                >円</span>
              </div>
            </template>
          </template>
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
      <ChoiceChips
        id="transaction-category"
        v-model="categoryId"
        legend="カテゴリ"
        radio-name="category"
        :choices="categoryChoices"
        :loading-error-message="isCategoriesLoadingError ? 'カテゴリを読み込めませんでした。' : undefined"
      />
      <ChoiceChips
        id="transaction-wallet"
        v-model="walletId"
        legend="お財布"
        radio-name="wallet"
        :choices="walletChoices"
        :loading-error-message="isWalletsLoadingError ? 'お財布を読み込めませんでした。' : undefined"
      />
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
        v-if="errorKind"
        role="alert"
        class="alert alert-soft alert-error"
      >
        <template v-if="errorKind === 'transactionDeleted'">
          この明細はすでに削除されています。
        </template>
        <template v-else-if="errorKind === 'categoryOrWalletDeleted'">
          選んだカテゴリまたはお財布はすでに削除されています。選び直してください。
        </template>
        <template v-else>
          {{ isEditing ? '保存できませんでした。' : '登録できませんでした。' }}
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
          type="submit"
          class="btn h-13 rounded-[14px] text-base shadow-none btn-primary md:h-11 md:min-w-30 md:rounded-xl md:px-6 md:text-[15px]"
          :aria-disabled="isPending"
        >
          <span
            v-if="isPending"
            class="loading loading-spinner"
          />
          {{ isEditing ? '保存' : '登録' }}
        </button>
      </div>
    </form>
  </ModalDialog>
</template>
