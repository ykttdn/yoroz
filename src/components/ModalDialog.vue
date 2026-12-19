<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'

// Modals built on this component are removed by v-if as soon as they close, so the parent wraps each of them in
// <Transition>, which keeps the dialog in the page until daisyUI's closing transition ends

const dialog = useTemplateRef('dialog')

// A dialog opened right after its insertion has no computed style of its closed state to transition from, and gets
// only daisyUI's @starting-style fade. getBoundingClientRect() makes the browser compute the style of the closed state
// before showModal() opens the dialog, so that the modal box slides in and the backdrop darkens
onMounted(() => {
  dialog.value?.getBoundingClientRect()
  dialog.value?.showModal()
})

defineExpose({ close: () => dialog.value?.close() })
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom open:bg-slate-900/40 md:modal-middle"
  >
    <slot />
  </dialog>
</template>
