<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { api, isNotFound, ResponseError } from '../api'
import CategoriesModal, {
  type CategoriesModalErrorKind,
  type CategoriesModalFocusTarget,
  type CategoryAction,
} from '../components/CategoriesModal.vue'
import { CATEGORIES_QUERY_KEY, useCategoriesQuery } from '../composables/useCategoriesQuery'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import type { Category } from '../types'

const emit = defineEmits<{ close: [] }>()

const modal = useTemplateRef('modal')

// isLoadingError rather than isError, since isError also turns true when fetching the list again fails, and the
// categories already listed and the open row would then be replaced with the error
const {
  data: categories,
  isPending: isCategoriesPending,
  isLoadingError: isCategoriesLoadingError,
} = useCategoriesQuery()

const selectedKind = ref<Category['kind']>('expense')

const currentAction = ref<CategoryAction>()
const categoryName = ref('')
const categoryEmoji = ref<string | null>(null)

watch(selectedKind, () => {
  currentAction.value = undefined
})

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
    endActionAndFocus({ button: 'edit', category })
  },
  onError: async (mutationError) => {
    if (isNotFound(mutationError)) {
      await queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY })
      focusOnceSettled({ button: 'add' })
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
    endActionAndFocus({ button: 'add' })
  },
  onError: () => {
    focusOnceSettled({ button: 'deleteCancel' })
  },
})

const isRequestPending = computed(() => isAddPending.value || isUpdatePending.value || isDeletePending.value)

const preventCloseWhilePending = usePreventCloseWhilePending(isRequestPending)

// Focuses the target once the request settles, so that focus doesn't fall to the body when ending an action removes the
// button that had it or a pending request disables every button. The mutations' callbacks run before isRequestPending
// turns false, while the target is still disabled and cannot take focus, and the target may appear only in the render
// that follows
const focusOnceSettled = async (target: CategoriesModalFocusTarget) => {
  await until(isRequestPending).toBe(false)
  await nextTick()
  modal.value?.focusButton(target)
}

const endActionAndFocus = (focusTarget: CategoriesModalFocusTarget) => {
  currentAction.value = undefined
  focusOnceSettled(focusTarget)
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

const errorKind = computed<CategoriesModalErrorKind | undefined>(() => {
  const error = addError.value ?? updateError.value ?? deleteError.value
  if (!error) {
    return undefined
  }
  if (error instanceof ResponseError && error.status === 409) {
    return 'duplicateName'
  }
  if (isNotFound(error)) {
    return 'categoryDeleted'
  }
  if (addError.value) {
    return 'addFailed'
  }
  if (updateError.value) {
    return 'updateFailed'
  }
  return 'deleteFailed'
})
</script>

<template>
  <CategoriesModal
    ref="modal"
    v-model:selected-kind="selectedKind"
    v-model:current-action="currentAction"
    v-model:category-name="categoryName"
    v-model:category-emoji="categoryEmoji"
    :categories="categories"
    :is-categories-pending="isCategoriesPending"
    :is-categories-loading-error="isCategoriesLoadingError"
    :is-request-pending="isRequestPending"
    :is-delete-pending="isDeletePending"
    :error-kind="errorKind"
    @add="addCategory({ name: categoryName, kind: selectedKind, emoji: categoryEmoji })"
    @update="updateCategory({ category: $event, json: { name: categoryName, emoji: categoryEmoji } })"
    @delete="deleteCategory($event)"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  />
</template>
