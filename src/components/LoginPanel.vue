<script setup lang="ts">
import type { LoginErrorKind } from '../../worker/loginError'

const { errorKind } = defineProps<{ errorKind: LoginErrorKind | undefined }>()

const errorMessages: Record<LoginErrorKind, string> = {
  cancelled: 'ログインがキャンセルされました。',
  forbidden: 'このアカウントではログインできません。',
  failed: 'ログインに失敗しました。もう一度お試しください。',
}
</script>

<template>
  <main class="flex min-h-svh items-center justify-center p-4">
    <div class="flex w-full max-w-sm flex-col items-center gap-4">
      <h1 class="font-['Space_Grotesk_Variable'] text-3xl font-bold tracking-[-0.02em]">
        yoroz
      </h1>
      <p
        v-if="errorKind"
        role="alert"
        class="alert alert-soft alert-error"
      >
        {{ errorMessages[errorKind] }}
      </p>
      <!-- A full page load, not a RouterLink: the OAuth flow lives in the Worker -->
      <a
        href="/auth/google"
        class="btn btn-primary"
      >Google でログイン</a>
    </div>
  </main>
</template>
