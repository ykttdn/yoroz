<script setup lang="ts">
import check2IconUrl from '../assets/icons/check-2.svg?no-inline'

defineProps<{
  legend: string
  radioName: string
  choices: { id: number | null, label: string, emoji: string | null, isDisabled: boolean }[]
  loadingErrorMessage: string | undefined
}>()

const chosenId = defineModel<number | null>({ required: true })
</script>

<template>
  <fieldset class="flex flex-col gap-2">
    <legend class="mb-2 text-[13px] font-medium text-slate-600">
      {{ legend }}
    </legend>
    <div class="flex flex-wrap gap-2">
      <label
        v-for="choice in choices"
        :key="String(choice.id)"
        class="group flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-[22px] border border-slate-300 px-3.5 py-2 text-sm has-checked:border-blue-600 has-checked:bg-blue-100 has-checked:pl-3 has-checked:font-semibold has-checked:text-blue-700 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-blue-600 has-disabled:cursor-default"
      >
        <input
          v-model="chosenId"
          type="radio"
          :name="radioName"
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
      v-if="loadingErrorMessage"
      class="text-sm text-error"
    >
      {{ loadingErrorMessage }}
    </p>
  </fieldset>
</template>
