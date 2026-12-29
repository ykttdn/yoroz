<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'

import { MAX_WALLET_NAME_LENGTH } from '../../worker/finances/limits'
import close18IconUrl from '../assets/icons/close-1.8.svg?no-inline'
import pencilIconUrl from '../assets/icons/pencil.svg?no-inline'
import plusIconUrl from '../assets/icons/plus.svg?no-inline'
import trashIconUrl from '../assets/icons/trash.svg?no-inline'
import type { Wallet } from '../types'
import ModalDialog from './ModalDialog.vue'
import NameForm from './NameForm.vue'

export type WalletAction = { action: 'add' } | { action: 'edit' | 'delete', wallet: Wallet }

export type WalletsModalErrorKind
  = 'duplicateName' | 'walletDeleted' | 'addFailed' | 'updateFailed' | 'deleteFailed'

export type WalletsModalFocusTarget = { button: 'add' } | { button: 'edit', wallet: Wallet }

const {
  wallets,
  isWalletsPending,
  isWalletsLoadingError,
  isRequestPending,
  isDeletePending,
  errorKind,
} = defineProps<{
  wallets: Wallet[] | undefined
  isWalletsPending: boolean
  isWalletsLoadingError: boolean
  isRequestPending: boolean
  isDeletePending: boolean
  errorKind: WalletsModalErrorKind | undefined
}>()

const currentAction = defineModel<WalletAction | undefined>('currentAction', { required: true })
const walletName = defineModel<string>('walletName', { required: true })

const emit = defineEmits<{
  add: []
  update: [wallet: Wallet]
  delete: [wallet: Wallet]
  cancel: [event: Event]
  close: []
}>()

const dialog = useTemplateRef('dialog')

const isEditing = (wallet: Wallet) =>
  currentAction.value?.action === 'edit' && currentAction.value.wallet.id === wallet.id
const isConfirmingDelete = (wallet: Wallet) =>
  currentAction.value?.action === 'delete' && currentAction.value.wallet.id === wallet.id

const addButtonId = 'wallet-add-button'
const editButtonId = (wallet: Wallet) => `wallet-${wallet.id}-edit-button`
const deleteButtonId = (wallet: Wallet) => `wallet-${wallet.id}-delete-button`

// Focuses the confirmation's cancel button, so that focus doesn't fall to the body when the confirmation replaces the
// trash button that opened it
const vFocus = { mounted: (element: HTMLElement) => element.focus() }

// Focuses the button that started the action, so that focus doesn't fall to the body when cancelling removes the input
// or the confirmation that had it. nextTick waits for the render that brings the button back
const cancelActionAndFocus = async (focusTargetId: string) => {
  currentAction.value = undefined
  await nextTick()
  document.getElementById(focusTargetId)?.focus()
}

const errorMessages: Record<WalletsModalErrorKind, string> = {
  duplicateName: '同じ名前のお財布がすでにあります。',
  walletDeleted: 'このお財布はすでに削除されています。',
  addFailed: '追加できませんでした。',
  updateFailed: '変更を保存できませんでした。',
  deleteFailed: '削除できませんでした。',
}

defineExpose({
  focusButton: (target: WalletsModalFocusTarget) => {
    const buttonId = target.button === 'add' ? addButtonId : editButtonId(target.wallet)
    document.getElementById(buttonId)?.focus()
  },
})
</script>

<template>
  <ModalDialog
    ref="dialog"
    aria-labelledby="wallets-modal-title"
    @cancel="emit('cancel', $event)"
    @close="emit('close')"
  >
    <div
      class="modal-box flex flex-col gap-4 rounded-t-3xl px-5 pt-2 pb-7 shadow-xl shadow-slate-900/20 md:max-w-120 md:rounded-[20px] md:px-7 md:pt-6"
    >
      <span
        aria-hidden="true"
        class="h-1 w-10 self-center rounded-full bg-slate-300 md:hidden"
      />
      <div class="-mt-1 flex items-center justify-between md:mt-0">
        <h2
          id="wallets-modal-title"
          class="text-lg font-bold md:text-xl"
        >
          お財布
        </h2>
        <button
          type="button"
          class="-mr-2.5 flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="閉じる"
          :disabled="isRequestPending"
          @click="dialog?.close()"
        >
          <svg
            class="size-5"
            aria-hidden="true"
          >
            <use :href="`${close18IconUrl}#icon`" />
          </svg>
        </button>
      </div>
      <span
        v-if="isWalletsPending"
        role="status"
        aria-label="読み込み中"
        class="loading mx-auto loading-spinner"
      />
      <p
        v-else-if="isWalletsLoadingError"
        role="alert"
        class="alert alert-soft alert-error"
      >
        お財布を読み込めませんでした。
      </p>
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <p
          v-if="wallets?.length === 0 && currentAction?.action !== 'add'"
          class="py-2 text-center text-sm text-slate-600"
        >
          お財布はありません。
        </p>
        <ul
          v-else
          class="divide-y divide-slate-200 rounded-2xl border border-slate-200"
        >
          <li
            v-for="wallet in wallets"
            :key="wallet.id"
            class="flex min-h-14 items-center gap-3 py-1.5 pr-1 first:rounded-t-[15px] last:rounded-b-[15px]"
            :class="{
              'bg-slate-50 pl-2.5': isEditing(wallet),
              'pl-3.5': !isEditing(wallet),
              'bg-red-50': isConfirmingDelete(wallet),
            }"
          >
            <NameForm
              v-if="isEditing(wallet)"
              v-model:name="walletName"
              :max-length="MAX_WALLET_NAME_LENGTH"
              :input-label="`${wallet.name}の新しい名前`"
              submit-label="保存"
              :is-pending="isRequestPending"
              @submit="emit('update', wallet)"
              @cancel="cancelActionAndFocus(editButtonId(wallet))"
            />
            <template v-else-if="isConfirmingDelete(wallet)">
              <span class="min-w-0 grow text-sm leading-normal wrap-break-word">「{{ wallet.name }}」を削除しますか？</span>
              <button
                v-focus
                type="button"
                class="btn h-11 shrink-0 rounded-[10px] border-0 bg-transparent px-3 text-sm font-medium text-slate-600 shadow-none hover:bg-red-100"
                :disabled="isRequestPending"
                @click="cancelActionAndFocus(deleteButtonId(wallet))"
              >
                キャンセル
              </button>
              <button
                type="button"
                class="btn mr-1.5 h-11 shrink-0 rounded-[10px] px-3.5 text-sm font-semibold shadow-none btn-error"
                :aria-disabled="isRequestPending"
                @click="emit('delete', wallet)"
              >
                <span
                  v-if="isDeletePending"
                  class="loading loading-xs loading-spinner"
                />
                削除
              </button>
            </template>
            <template v-else>
              <span class="min-w-0 grow text-[15px] wrap-break-word">{{ wallet.name }}</span>
              <div class="flex shrink-0">
                <button
                  :id="editButtonId(wallet)"
                  type="button"
                  class="flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  :aria-label="`${wallet.name}の名前を変更`"
                  :disabled="isRequestPending"
                  @click="currentAction = { action: 'edit', wallet }"
                >
                  <svg
                    class="size-4.5"
                    aria-hidden="true"
                  >
                    <use :href="`${pencilIconUrl}#icon`" />
                  </svg>
                </button>
                <button
                  :id="deleteButtonId(wallet)"
                  type="button"
                  class="flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  :aria-label="`${wallet.name}を削除`"
                  :disabled="isRequestPending"
                  @click="currentAction = { action: 'delete', wallet }"
                >
                  <svg
                    class="size-4.5"
                    aria-hidden="true"
                  >
                    <use :href="`${trashIconUrl}#icon`" />
                  </svg>
                </button>
              </div>
            </template>
          </li>
          <li
            v-if="currentAction?.action === 'add'"
            class="flex min-h-14 items-center bg-slate-50 py-1.5 pr-1 pl-2.5 first:rounded-t-[15px] last:rounded-b-[15px]"
          >
            <NameForm
              v-model:name="walletName"
              :max-length="MAX_WALLET_NAME_LENGTH"
              input-label="新しいお財布の名前"
              submit-label="追加"
              :is-pending="isRequestPending"
              @submit="emit('add')"
              @cancel="cancelActionAndFocus(addButtonId)"
            />
          </li>
        </ul>
        <button
          v-if="currentAction?.action !== 'add'"
          :id="addButtonId"
          type="button"
          class="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-dashed border-slate-300 text-[15px] font-semibold text-blue-600 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 md:h-11 md:rounded-xl"
          :disabled="isRequestPending"
          @click="currentAction = { action: 'add' }"
        >
          <svg
            class="size-4.5"
            aria-hidden="true"
          >
            <use :href="`${plusIconUrl}#icon`" />
          </svg>
          お財布を追加
        </button>
      </div>
      <p
        v-if="errorKind"
        role="alert"
        class="alert alert-soft alert-error"
      >
        {{ errorMessages[errorKind] }}
      </p>
    </div>
  </ModalDialog>
</template>
