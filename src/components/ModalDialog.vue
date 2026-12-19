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

// Dispatching a cancel event before closing passes a click outside the modal box through the same cancel handler as
// Escape, so that a modal can keep itself open while its request is pending by preventing that event
const closeUnlessCancelPrevented = () => {
  const cancel = new Event('cancel', { cancelable: true })
  dialog.value?.dispatchEvent(cancel)
  if (!cancel.defaultPrevented) {
    dialog.value?.close()
  }
}

defineExpose({ close: () => dialog.value?.close() })
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom open:bg-slate-900/40 md:modal-middle"
  >
    <slot />
    <div
      aria-hidden="true"
      class="modal-backdrop"
      @click="closeUnlessCancelPrevented"
    />
  </dialog>
</template>
