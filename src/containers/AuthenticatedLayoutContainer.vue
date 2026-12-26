<script setup lang="ts">
import { useEventListener } from '@vueuse/core'

import { fetchUser } from '../auth'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout.vue'
import { currentUser, sessionEnded } from '../session'

// Lets a view that makes no API calls notice a session that ended while the tab was in the background
const checkSessionOnTabShown = async () => {
  if (document.visibilityState !== 'visible' || sessionEnded.value) {
    return
  }
  try {
    // null means a 401, which the API client has already reported as an expired session
    const user = await fetchUser()
    if (user) {
      // Signing in again elsewhere refreshes the name and email in the session, so the header follows them here
      currentUser.value = user
    }
  } catch {
    // Without this, a check made offline or answered with an error would be logged as an uncaught error on every tab
    // switch. A failed check says nothing about the session, so ending it here would show the modal whenever the
    // network drops
  }
}

useEventListener(document, 'visibilitychange', checkSessionOnTabShown)

const reload = () => location.reload()
</script>

<template>
  <AuthenticatedLayout
    :user="currentUser"
    :session-ended="sessionEnded"
    @reload="reload"
  />
</template>
