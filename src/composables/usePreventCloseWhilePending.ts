import { onKeyStroke } from '@vueuse/core'
import type { Ref } from 'vue'

// Closing a modal unmounts it while its request goes on, so the request's result could no longer be shown.
// Escape's keydown is prevented as well as the dialog's cancel event, since Chrome lets a cancel event be prevented
// only once after each user action
export const usePreventCloseWhilePending = (isPending: Readonly<Ref<boolean>>) => {
  const preventCloseWhilePending = (event: Event) => {
    if (isPending.value) {
      event.preventDefault()
    }
  }
  onKeyStroke('Escape', preventCloseWhilePending)
  return preventCloseWhilePending
}
