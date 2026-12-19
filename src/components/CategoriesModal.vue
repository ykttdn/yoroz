<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import { api, isNotFound, ResponseError } from '../api'
import close18IconUrl from '../assets/icons/close-1.8.svg?no-inline'
import pencilIconUrl from '../assets/icons/pencil.svg?no-inline'
import plusIconUrl from '../assets/icons/plus.svg?no-inline'
import trashIconUrl from '../assets/icons/trash.svg?no-inline'
import { CATEGORIES_QUERY_KEY, useCategoriesQuery } from '../composables/useCategoriesQuery'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import type { Category } from '../types'
import CategoryForm from './CategoryForm.vue'

const emit = defineEmits<{ close: [] }>()

const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value?.showModal())

// isLoadingError rather than isError, since isError also turns true when fetching the list again fails, and the
// categories already listed and the open row would then be replaced with the error
const {
  data: categories,
  isPending: isCategoriesPending,
  isLoadingError: isCategoriesLoadingError,
} = useCategoriesQuery()

const kindChoices = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '収入' },
] as const

const selectedKind = ref<Category['kind']>('expense')
const categoriesOfSelectedKind = computed(() =>
  (categories.value ?? []).filter(category => category.kind === selectedKind.value))

const currentAction = ref<{ action: 'add' } | { action: 'edit' | 'delete', category: Category }>()
const categoryName = ref('')
const categoryEmoji = ref<string | null>(null)

watch(selectedKind, () => {
  currentAction.value = undefined
})

const isEditing = (category: Category) =>
  currentAction.value?.action === 'edit' && currentAction.value.category.id === category.id
const isConfirmingDelete = (category: Category) =>
  currentAction.value?.action === 'delete' && currentAction.value.category.id === category.id

const addButtonId = 'category-add-button'
const editButtonId = (category: Category) => `category-${category.id}-edit-button`
const deleteButtonId = (category: Category) => `category-${category.id}-delete-button`
const deleteCancelButtonId = 'category-delete-cancel-button'

// The confirmation replaces the trash button that opened it, so focus would otherwise fall to the body
const vFocus = { mounted: (element: HTMLElement) => element.focus() }

const queryClient = useQueryClient()

const { mutate: addCategory, isPending: isAddPending, error: addError, reset: resetAdd } = useMutation({
  mutationFn: async (json: Omit<Category, 'id'>) => {
    const res = await api.finances.categories.$post({ json })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/categories failed: ${res.status}`, res.status)
    }
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY })
    categoryName.value = ''
    categoryEmoji.value = null
  },
})

const { mutate: updateCategory, isPending: isUpdatePending, error: updateError, reset: resetUpdate } = useMutation({
  mutationFn: async ({ category, json }: { category: Category, json: Pick<Category, 'name' | 'emoji'> }) => {
    const res = await api.finances.categories[':id'].$put({ param: { id: String(category.id) }, json })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/categories failed: ${res.status}`, res.status)
    }
  },
  onSuccess: async (_, { category }) => {
    await queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY })
    endActionAndFocus(editButtonId(category))
  },
  onError: async (mutationError) => {
    if (isNotFound(mutationError)) {
      await queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY })
      focusOnceSettled(addButtonId)
    }
  },
})

const { mutate: deleteCategory, isPending: isDeletePending, error: deleteError, reset: resetDelete } = useMutation({
  mutationFn: async (category: Category) => {
    const res = await api.finances.categories[':id'].$delete({ param: { id: String(category.id) } })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/categories failed: ${res.status}`, res.status)
    }
  },
  onSuccess: async () => {
    // Fetches the transactions again as well, so that saving a transaction from an edit modal doesn't fail with a 409
    // for the deleted category's ID, which the server has taken out of the transactions. Not awaited, since this modal
    // doesn't show the transactions
    queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    await queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY })
    endActionAndFocus(addButtonId)
  },
  onError: () => {
    focusOnceSettled(deleteCancelButtonId)
  },
})

const isRequestPending = computed(() => isAddPending.value || isUpdatePending.value || isDeletePending.value)

const preventCloseWhilePending = usePreventCloseWhilePending(isRequestPending)

// Ending an action removes the button that had focus, and a pending request disables every button, so focus would
// otherwise fall to the body. The mutations' callbacks run before isRequestPending turns false, while the target is
// still disabled and cannot take focus, and the target may appear only in the render that follows
const focusOnceSettled = async (id: string) => {
  await until(isRequestPending).toBe(false)
  await nextTick()
  document.getElementById(id)?.focus()
}

const endActionAndFocus = (focusTargetId: string) => {
  currentAction.value = undefined
  focusOnceSettled(focusTargetId)
}

// Prepares the inputs and the error for the action just started, so that the inputs of an edited category start with
// its current name and emoji, and an error doesn't stay shown after its action ends or another action starts
watch(currentAction, () => {
  const editedCategory = currentAction.value?.action === 'edit' ? currentAction.value.category : undefined
  categoryName.value = editedCategory?.name ?? ''
  categoryEmoji.value = editedCategory?.emoji ?? null
  resetAdd()
  resetUpdate()
  resetDelete()
})

// Resets the add and update mutations when categoryName changes, so that an error about the name last submitted
// isn't shown below a different name typed since
watch(categoryName, () => {
  resetAdd()
  resetUpdate()
})

const errorMessage = computed(() => {
  const error = addError.value ?? updateError.value ?? deleteError.value
  if (!error) {
    return undefined
  }
  if (error instanceof ResponseError && error.status === 409) {
    return '同じ名前のカテゴリがすでにあります。'
  }
  if (isNotFound(error)) {
    return 'このカテゴリはすでに削除されています。'
  }
  if (addError.value) {
    return '追加できませんでした。'
  }
  return updateError.value ? '変更を保存できませんでした。' : '削除できませんでした。'
})
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom open:bg-slate-900/40 md:modal-middle"
    aria-labelledby="categories-modal-title"
    @cancel="preventCloseWhilePending"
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
            <CategoryForm
              v-if="isEditing(category)"
              v-model:name="categoryName"
              v-model:emoji="categoryEmoji"
              :emoji-button-label="`${category.name}の絵文字を選ぶ`"
              :input-label="`${category.name}の新しい名前`"
              submit-label="保存"
              :is-pending="isRequestPending"
              @submit="updateCategory({ category, json: { name: categoryName, emoji: categoryEmoji } })"
              @cancel="endActionAndFocus(editButtonId(category))"
            />
            <template v-else-if="isConfirmingDelete(category)">
              <span class="min-w-0 grow text-sm leading-normal wrap-break-word">「{{ category.name }}」を削除しますか？</span>
              <button
                :id="deleteCancelButtonId"
                v-focus
                type="button"
                class="btn h-11 shrink-0 rounded-[10px] border-0 bg-transparent px-3 text-sm font-medium text-slate-600 shadow-none hover:bg-red-100"
                :disabled="isRequestPending"
                @click="endActionAndFocus(deleteButtonId(category))"
              >
                キャンセル
              </button>
              <button
                type="button"
                class="btn mr-1.5 h-11 shrink-0 rounded-[10px] px-3.5 text-sm font-semibold shadow-none btn-error"
                :disabled="isRequestPending"
                @click="deleteCategory(category)"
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
            <CategoryForm
              v-model:name="categoryName"
              v-model:emoji="categoryEmoji"
              emoji-button-label="新しいカテゴリの絵文字を選ぶ"
              input-label="新しいカテゴリの名前"
              submit-label="追加"
              :is-pending="isRequestPending"
              @submit="addCategory({ name: categoryName, kind: selectedKind, emoji: categoryEmoji })"
              @cancel="endActionAndFocus(addButtonId)"
            />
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
        v-if="errorMessage"
        role="alert"
        class="alert alert-soft alert-error"
      >
        {{ errorMessage }}
      </p>
    </div>
  </dialog>
</template>
