<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'

import userIconUrl from '../assets/icons/user.svg?no-inline'
import type { SessionEndReason } from '../session'
import type { User } from '../types'

const { user, sessionEnded } = defineProps<{ user: User | null, sessionEnded: SessionEndReason | null }>()

const emit = defineEmits<{ reload: [] }>()

const sessionEndedDialog = useTemplateRef('sessionEndedDialog')

// showModal() rather than the open attribute, so the page behind can't be used while its requests would fail or act
// as another account
const openSessionEndedDialog = () => {
  const dialog = sessionEndedDialog.value
  if (dialog && !dialog.open) {
    dialog.showModal()
  }
}

watch(sessionEndedDialog, openSessionEndedDialog)

const sessionEndedMessages = {
  switched: {
    title: '別のアカウントでログインされました',
    body: '別のタブで別のアカウントにログインされました。再読み込みしてください。',
  },
  expired: {
    title: 'ログインが必要です',
    body: 'セッションが切れました。もう一度ログインしてください。',
  },
} as const

const mainNavLinks = [
  { routeName: 'home', label: 'ホーム' },
  { routeName: 'finances', label: '家計簿' },
] as const
</script>

<template>
  <header
    v-if="user"
    class="bg-white md:border-b md:border-slate-200"
  >
    <div
      class="mx-auto flex h-14 max-w-280 items-center justify-between pr-2 pl-5 md:h-16 md:justify-start md:gap-8 md:px-8"
    >
      <RouterLink
        :to="{ name: 'home' }"
        class="font-['Space_Grotesk_Variable'] text-xl font-bold tracking-[-0.02em] transition-opacity hover:opacity-70 md:text-[22px]"
      >
        yoroz
      </RouterLink>
      <nav
        aria-label="メイン"
        class="hidden flex-1 gap-1 md:flex"
      >
        <!-- RouterLink sets aria-current="page" on the link to the route being shown -->
        <RouterLink
          v-for="link in mainNavLinks"
          :key="link.routeName"
          :to="{ name: link.routeName }"
          class="flex h-11 items-center rounded-[10px] px-3.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 aria-[current=page]:bg-slate-100 aria-[current=page]:font-semibold aria-[current=page]:text-slate-900"
        >
          {{ link.label }}
        </RouterLink>
      </nav>
      <button
        type="button"
        class="flex size-11 cursor-pointer items-center justify-center rounded-full [anchor-name:--user-menu]"
        popovertarget="user-menu"
        aria-label="ユーザーメニュー"
      >
        <span class="flex size-8 items-center justify-center rounded-full bg-blue-100 text-blue-600 md:size-8.5">
          <svg
            class="size-4.5"
            aria-hidden="true"
          >
            <use :href="`${userIconUrl}#icon`" />
          </svg>
        </span>
      </button>
    </div>
    <ul
      id="user-menu"
      popover
      class="menu dropdown dropdown-end w-52 rounded-box border border-slate-200 bg-base-100 shadow-lg shadow-slate-900/20 [position-anchor:--user-menu]"
    >
      <li class="menu-title text-base-content">
        {{ user.name || user.email }}
      </li>
      <li>
        <!-- menu styles only an item's direct child, so the button is that child and reaches the form outside via the
             form attribute -->
        <button
          type="submit"
          form="logout-form"
        >
          ログアウト
        </button>
      </li>
    </ul>
    <form
      id="logout-form"
      method="post"
      action="/auth/logout"
    />
  </header>
  <main>
    <RouterView />
  </main>
  <!-- Closing the modal would only leave a page whose requests all fail or act as another account. Chrome lets a second
       Escape through despite the cancelled cancel event, so the modal reopens once closed -->
  <dialog
    v-if="sessionEnded"
    ref="sessionEndedDialog"
    class="modal modal-bottom bg-slate-900/40 md:modal-middle"
    aria-labelledby="session-ended-title"
    @cancel.prevent
    @close="openSessionEndedDialog"
  >
    <div
      class="modal-box flex flex-col gap-5 rounded-t-3xl px-5 pt-2 pb-7 shadow-xl shadow-slate-900/20 md:max-w-130 md:rounded-[20px] md:px-7 md:pt-6"
    >
      <span
        aria-hidden="true"
        class="h-1 w-10 self-center rounded-full bg-slate-300 md:hidden"
      />
      <h2
        id="session-ended-title"
        class="text-lg font-bold md:text-xl"
      >
        {{ sessionEndedMessages[sessionEnded].title }}
      </h2>
      <p class="text-[15px]">
        {{ sessionEndedMessages[sessionEnded].body }}
      </p>
      <div class="mt-1 flex flex-col md:flex-row md:justify-end">
        <button
          v-if="sessionEnded === 'switched'"
          type="button"
          class="btn h-13 rounded-[14px] text-base shadow-none btn-primary md:h-11 md:min-w-30 md:rounded-xl md:px-6 md:text-[15px]"
          @click="emit('reload')"
        >
          再読み込み
        </button>
        <!-- A full page load, not a RouterLink: the OAuth flow lives in the Worker -->
        <a
          v-else
          href="/auth/google"
          class="btn h-13 rounded-[14px] text-base shadow-none btn-primary md:h-11 md:min-w-30 md:rounded-xl md:px-6 md:text-[15px]"
        >Google でログイン</a>
      </div>
    </div>
  </dialog>
</template>
