<script setup lang="ts">
import type { EmojiClickEvent, I18n } from 'emoji-picker-element/shared'
import emojiDataUrl from 'emoji-picker-element-data/ja/emojibase/data.json?url'
import { ref, useId, useTemplateRef } from 'vue'

import faceSmileIconUrl from '../assets/icons/face-smile.svg?no-inline'

const { label, isPending } = defineProps<{ label: string, isPending: boolean }>()

const emoji = defineModel<string | null>({ required: true })

const popoverId = `emoji-picker-${useId()}`

const button = useTemplateRef('button')
const popover = useTemplateRef('popover')

const pickerI18n = ref<I18n>()
const isPickerLoadingError = ref(false)

const loadPicker = async ({ newState }: ToggleEvent) => {
  if (newState !== 'open' || pickerI18n.value) {
    return
  }
  isPickerLoadingError.value = false
  try {
    const [, { default: ja }] = await Promise.all([
      import('emoji-picker-element'),
      import('emoji-picker-element/i18n/ja'),
    ])
    pickerI18n.value = ja
  } catch {
    isPickerLoadingError.value = true
  }
}

const closePicker = () => {
  popover.value?.hidePopover()
  button.value?.focus()
}

const chooseEmoji = ({ detail: { unicode } }: EmojiClickEvent) => {
  // The if is only for the type: unicode can be undefined for a custom emoji, but this picker shows none
  if (unicode) {
    emoji.value = unicode
  }
  closePicker()
}

const removeEmoji = () => {
  emoji.value = null
  closePicker()
}
</script>

<template>
  <button
    ref="button"
    type="button"
    class="flex h-10 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-slate-300 bg-white hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
    :aria-label="label"
    aria-haspopup="dialog"
    :popovertarget="popoverId"
    :style="`anchor-name: --${popoverId}`"
    :disabled="isPending"
  >
    <span
      v-if="emoji"
      aria-hidden="true"
      class="text-xl leading-none"
    >{{ emoji }}</span>
    <svg
      v-else
      class="size-5 text-slate-500"
      aria-hidden="true"
    >
      <use :href="`${faceSmileIconUrl}#icon`" />
    </svg>
  </button>
  <div
    :id="popoverId"
    ref="popover"
    popover
    role="dialog"
    :aria-label="label"
    class="dropdown overflow-hidden rounded-box border border-slate-200 bg-white shadow-lg shadow-slate-900/20 [position-try-fallbacks:flip-block]"
    :style="`position-anchor: --${popoverId}`"
    @toggle="loadPicker"
  >
    <!-- The light class keeps the picker from turning dark when the OS is in dark mode, since the app has no dark
         theme. It is the picker's own class, not Tailwind's -->
    <!-- eslint-disable tailwindcss/no-custom-classname -->
    <emoji-picker
      v-if="pickerI18n"
      class="light h-90 [--border-size:0]"
      locale="ja"
      :data-source="emojiDataUrl"
      :i18n.prop="pickerI18n"
      @emoji-click="chooseEmoji"
    />
    <!-- eslint-enable tailwindcss/no-custom-classname -->
    <p
      v-else-if="isPickerLoadingError"
      role="alert"
      class="px-4 py-3 text-sm text-red-800"
    >
      絵文字を読み込めませんでした。
    </p>
    <div
      v-else
      class="flex justify-center p-6"
    >
      <span
        role="status"
        aria-label="読み込み中"
        class="loading loading-spinner"
      />
    </div>
    <button
      v-if="emoji"
      type="button"
      class="block h-11 w-full cursor-pointer border-t border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-100"
      @click="removeEmoji"
    >
      絵文字を外す
    </button>
  </div>
</template>
