<script setup lang="ts">
import { computed, nextTick, useTemplateRef } from 'vue'

import { MAX_CATEGORY_NAME_LENGTH } from '../../worker/finances/limits'
import close18IconUrl from '../assets/icons/close-1.8.svg?no-inline'
import pencilIconUrl from '../assets/icons/pencil.svg?no-inline'
import plusIconUrl from '../assets/icons/plus.svg?no-inline'
import trashIconUrl from '../assets/icons/trash.svg?no-inline'
import type { Category } from '../types'
import EmojiPickerButton from './EmojiPickerButton.vue'
import ModalDialog from './ModalDialog.vue'
import NameForm from './NameForm.vue'

export type CategoryAction = { action: 'add' } | { action: 'edit' | 'delete', category: Category }

export type CategoriesModalErrorKind
  = 'duplicateName' | 'categoryDeleted' | 'addFailed' | 'updateFailed' | 'deleteFailed'

export type CategoriesModalFocusTarget = { button: 'add' } | { button: 'edit', category: Category }

const {
  categories,
  isCategoriesPending,
  isCategoriesLoadingError,
  isRequestPending,
  isDeletePending,
  errorKind,
} = defineProps<{
  categories: Category[] | undefined
  isCategoriesPending: boolean
  isCategoriesLoadingError: boolean
  isRequestPending: boolean
  isDeletePending: boolean
  errorKind: CategoriesModalErrorKind | undefined
}>()

const selectedKind = defineModel<Category['kind']>('selectedKind', { required: true })
const currentAction = defineModel<CategoryAction | undefined>('currentAction', { required: true })
const categoryName = defineModel<string>('categoryName', { required: true })
const categoryEmoji = defineModel<string | null>('categoryEmoji', { required: true })

const emit = defineEmits<{
  add: []
  update: [category: Category]
  delete: [category: Category]
  cancel: [event: Event]
  close: []
}>()

const dialog = useTemplateRef('dialog')

const kindChoices = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '収入' },
] as const

const categoriesOfSelectedKind = computed(() =>
  (categories ?? []).filter(category => category.kind === selectedKind.value))

const isEditing = (category: Category) =>
  currentAction.value?.action === 'edit' && currentAction.value.category.id === category.id
const isConfirmingDelete = (category: Category) =>
  currentAction.value?.action === 'delete' && currentAction.value.category.id === category.id

const addButtonId = 'category-add-button'
const editButtonId = (category: Category) => `category-${category.id}-edit-button`
const deleteButtonId = (category: Category) => `category-${category.id}-delete-button`

// Focuses the confirmation's cancel button, so that focus doesn't fall to the body when the confirmation replaces the
// trash button that opened it
const vFocus = { mounted: (element: HTMLElement) => element.focus() }

// Focuses the button that started the action, so that focus doesn't fall to the body when cancelling removes the input
// or the confirmation that had it. The button appears only in the render that follows
const cancelActionAndFocus = async (focusTargetId: string) => {
  currentAction.value = undefined
  await nextTick()
  document.getElementById(focusTargetId)?.focus()
}

const errorMessages: Record<CategoriesModalErrorKind, string> = {
  duplicateName: '同じ名前のカテゴリがすでにあります。',
  categoryDeleted: 'このカテゴリはすでに削除されています。',
  addFailed: '追加できませんでした。',
  updateFailed: '変更を保存できませんでした。',
  deleteFailed: '削除できませんでした。',
}

defineExpose({
  focusButton: (target: CategoriesModalFocusTarget) => {
    const buttonId = target.button === 'add' ? addButtonId : editButtonId(target.category)
    document.getElementById(buttonId)?.focus()
  },
})
</script>

<template>
  <ModalDialog
    ref="dialog"
    aria-labelledby="categories-modal-title"
    @cancel="emit('cancel', $event)"
    @close="emit('close')"
  >
    <div
      class="modal-box flex flex-col gap-4 rounded-t-3xl px-5 pt-2 pb-7 shadow-xl shadow-slate-900/20 md:max-w-120 md:rounded-[20px] md:px-7 md:pt-6"
    >
      <span
        aria-hidden="true"
        class="h-1 w-10 self-center rounded-full bg-slate-300 md:hidden"
      />
      <div class="-mt-1 flex items-center justify-between md:mt-0">
        <h2
          id="categories-modal-title"
          class="text-lg font-bold md:text-xl"
        >
          カテゴリ
        </h2>
        <button
          type="button"
          class="-mr-2.5 flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="閉じる"
          :disabled="isRequestPending"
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
      <div
        role="radiogroup"
        aria-label="収支"
        class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
      >
        <label
          v-for="kindChoice in kindChoices"
          :key="kindChoice.value"
          class="flex h-11 cursor-pointer items-center justify-center rounded-[9px] text-sm font-medium text-slate-600 has-checked:bg-white has-checked:font-semibold has-checked:text-slate-900 has-focus-visible:outline-2 has-focus-visible:outline-blue-600 has-disabled:cursor-not-allowed"
        >
          <input
            v-model="selectedKind"
            type="radio"
            name="category-kind"
            :value="kindChoice.value"
            :autofocus="kindChoice.value === selectedKind"
            class="sr-only"
            :disabled="isRequestPending"
          >
          {{ kindChoice.label }}
        </label>
      </div>
      <span
        v-if="isCategoriesPending"
        role="status"
        aria-label="読み込み中"
        class="loading mx-auto loading-spinner"
      />
      <p
        v-else-if="isCategoriesLoadingError"
        role="alert"
        class="alert alert-soft alert-error"
      >
        カテゴリを読み込めませんでした。
      </p>
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <p
          v-if="categoriesOfSelectedKind.length === 0 && currentAction?.action !== 'add'"
          class="py-2 text-center text-sm text-slate-600"
        >
          カテゴリはありません。
        </p>
        <ul
          v-else
          class="divide-y divide-slate-200 rounded-2xl border border-slate-200"
        >
          <li
            v-for="category in categoriesOfSelectedKind"
            :key="category.id"
            class="flex min-h-14 items-center gap-3 py-1.5 pr-1 first:rounded-t-[15px] last:rounded-b-[15px]"
            :class="{
              'bg-slate-50 pl-2.5': isEditing(category),
              'pl-3.5': !isEditing(category),
              'bg-red-50': isConfirmingDelete(category),
            }"
          >
            <NameForm
              v-if="isEditing(category)"
              v-model:name="categoryName"
              :max-length="MAX_CATEGORY_NAME_LENGTH"
              :input-label="`${category.name}の新しい名前`"
              submit-label="保存"
              :is-pending="isRequestPending"
              @submit="emit('update', category)"
              @cancel="cancelActionAndFocus(editButtonId(category))"
            >
              <EmojiPickerButton
                v-model="categoryEmoji"
                :label="`${category.name}の絵文字を選ぶ`"
                :is-pending="isRequestPending"
              />
            </NameForm>
            <template v-else-if="isConfirmingDelete(category)">
              <span class="min-w-0 grow text-sm leading-normal wrap-break-word">「{{ category.name }}」を削除しますか？</span>
              <button
                v-focus
                type="button"
                class="btn h-11 shrink-0 rounded-[10px] border-0 bg-transparent px-3 text-sm font-medium text-slate-600 shadow-none hover:bg-red-100"
                :disabled="isRequestPending"
                @click="cancelActionAndFocus(deleteButtonId(category))"
              >
                キャンセル
              </button>
              <button
                type="button"
                class="btn mr-1.5 h-11 shrink-0 rounded-[10px] px-3.5 text-sm font-semibold shadow-none btn-error"
                :aria-disabled="isRequestPending"
                @click="emit('delete', category)"
              >
                <span
                  v-if="isDeletePending"
                  class="loading loading-xs loading-spinner"
                />
                削除
              </button>
            </template>
            <template v-else>
              <div class="flex min-w-0 grow items-center gap-1">
                <span
                  v-if="category.emoji"
                  aria-hidden="true"
                  class="shrink-0 text-lg leading-none"
                >{{ category.emoji }}</span>
                <span class="min-w-0 grow text-[15px] wrap-break-word">{{ category.name }}</span>
              </div>
              <div class="flex shrink-0">
                <button
                  :id="editButtonId(category)"
                  type="button"
                  class="flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  :aria-label="`${category.name}の名前を変更`"
                  :disabled="isRequestPending"
                  @click="currentAction = { action: 'edit', category }"
                >
                  <svg
                    class="size-4.5"
                    aria-hidden="true"
                  >
                    <use :href="`${pencilIconUrl}#icon`" />
                  </svg>
                </button>
                <button
                  :id="deleteButtonId(category)"
                  type="button"
                  class="flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  :aria-label="`${category.name}を削除`"
                  :disabled="isRequestPending"
                  @click="currentAction = { action: 'delete', category }"
                >
                  <svg
                    class="size-4.5"
                    aria-hidden="true"
                  >
                    <use :href="`${trashIconUrl}#icon`" />
                  </svg>
                </button>
              </div>
            </template>
          </li>
          <li
            v-if="currentAction?.action === 'add'"
            class="flex min-h-14 items-center bg-slate-50 py-1.5 pr-1 pl-2.5 first:rounded-t-[15px] last:rounded-b-[15px]"
          >
            <NameForm
              v-model:name="categoryName"
              :max-length="MAX_CATEGORY_NAME_LENGTH"
              input-label="新しいカテゴリの名前"
              submit-label="追加"
              :is-pending="isRequestPending"
              @submit="emit('add')"
              @cancel="cancelActionAndFocus(addButtonId)"
            >
              <EmojiPickerButton
                v-model="categoryEmoji"
                label="新しいカテゴリの絵文字を選ぶ"
                :is-pending="isRequestPending"
              />
            </NameForm>
          </li>
        </ul>
        <button
          v-if="currentAction?.action !== 'add'"
          :id="addButtonId"
          type="button"
          class="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-dashed border-slate-300 text-[15px] font-semibold text-blue-600 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 md:h-11 md:rounded-xl"
          :disabled="isRequestPending"
          @click="currentAction = { action: 'add' }"
        >
          <svg
            class="size-4.5"
            aria-hidden="true"
          >
            <use :href="`${plusIconUrl}#icon`" />
          </svg>
          カテゴリを追加
        </button>
      </div>
      <p
        v-if="errorKind"
        role="alert"
        class="alert alert-soft alert-error"
      >
        {{ errorMessages[errorKind] }}
      </p>
    </div>
  </ModalDialog>
</template>
