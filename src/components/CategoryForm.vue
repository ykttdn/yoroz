<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'

import { MAX_CATEGORY_NAME_LENGTH } from '../../worker/finances/limits'
import check22IconUrl from '../assets/icons/check-2.2.svg?no-inline'
import close18IconUrl from '../assets/icons/close-1.8.svg?no-inline'
import EmojiPickerButton from './EmojiPickerButton.vue'

const { emojiButtonLabel, inputLabel, submitLabel, isPending } = defineProps<{
  emojiButtonLabel: string
  inputLabel: string
  submitLabel: string
  isPending: boolean
}>()

const name = defineModel<string>('name', { required: true })
const emoji = defineModel<string | null>('emoji', { required: true })

const emit = defineEmits<{ submit: [], cancel: [] }>()

const input = useTemplateRef('input')

onMounted(() => input.value?.focus())

watch(name, () => {
  input.value?.setCustomValidity(
    name.value.length > MAX_CATEGORY_NAME_LENGTH ? `${MAX_CATEGORY_NAME_LENGTH}文字以内で入力してください` : '',
  )
})
</script>

<template>
  <form
    class="flex grow items-center gap-2"
    @submit.prevent="emit('submit')"
  >
    <EmojiPickerButton
      v-model="emoji"
      :label="emojiButtonLabel"
      :is-pending="isPending"
    />
    <input
      ref="input"
      v-model="name"
      type="text"
      required
      pattern=".*\S.*"
      title="空白以外の文字を入力してください"
      :readonly="isPending"
      :aria-label="inputLabel"
      class="input h-10 min-w-0 grow rounded-[10px] border-2 border-blue-600 px-2.5 text-[15px]"
    >
    <button
      type="button"
      class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
      aria-label="キャンセル"
      :disabled="isPending"
      @click="emit('cancel')"
    >
      <svg
        class="size-4.5"
        aria-hidden="true"
      >
        <use :href="`${close18IconUrl}#icon`" />
      </svg>
    </button>
    <button
      type="submit"
      class="btn size-11 shrink-0 rounded-xl p-0 shadow-none btn-primary"
      :aria-label="submitLabel"
      :aria-disabled="isPending"
    >
      <span
        v-if="isPending"
        class="loading loading-sm loading-spinner"
      />
      <svg
        v-else
        class="size-4.5"
        aria-hidden="true"
      >
        <use :href="`${check22IconUrl}#icon`" />
      </svg>
    </button>
  </form>
</template>
