<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { until } from '@vueuse/core'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { api, isNotFound, ResponseError } from '../api'
import WalletsModal, {
  type WalletAction,
  type WalletsModalErrorKind,
  type WalletsModalFocusTarget,
} from '../components/WalletsModal.vue'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import { useWalletsQuery, WALLETS_QUERY_KEY } from '../composables/useWalletsQuery'
import type { Wallet } from '../types'

const emit = defineEmits<{ close: [] }>()

const modal = useTemplateRef('modal')

// isLoadingError rather than isError, so that the wallets already listed and the open row aren't replaced with the
// error when fetching the list again fails
const {
  data: wallets,
  isPending: isWalletsPending,
  isLoadingError: isWalletsLoadingError,
} = useWalletsQuery()

const currentAction = ref<WalletAction>()
const walletName = ref('')

const queryClient = useQueryClient()

const { mutate: addWallet, isPending: isAddPending, error: addError, reset: resetAdd } = useMutation({
  mutationFn: async (json: Omit<Wallet, 'id'>) => {
    const res = await api.finances.wallets.$post({ json })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/wallets failed: ${res.status}`, res.status)
    }
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY })
    walletName.value = ''
  },
})

const { mutate: updateWallet, isPending: isUpdatePending, error: updateError, reset: resetUpdate } = useMutation({
  mutationFn: async ({ wallet, json }: { wallet: Wallet, json: Omit<Wallet, 'id'> }) => {
    const res = await api.finances.wallets[':id'].$put({ param: { id: String(wallet.id) }, json })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/wallets failed: ${res.status}`, res.status)
    }
  },
  onSuccess: async (_, { wallet }) => {
    await queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY })
    endActionAndFocus({ button: 'edit', wallet })
  },
  onError: async (mutationError) => {
    if (isNotFound(mutationError)) {
      await queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY })
      focusOnceSettled({ button: 'add' })
    }
  },
})

const { mutate: deleteWallet, isPending: isDeletePending, error: deleteError, reset: resetDelete } = useMutation({
  mutationFn: async (wallet: Wallet) => {
    const res = await api.finances.wallets[':id'].$delete({ param: { id: String(wallet.id) } })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/wallets failed: ${res.status}`, res.status)
    }
  },
  onSuccess: async () => {
    queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    await queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY })
    endActionAndFocus({ button: 'add' })
  },
})

const isRequestPending = computed(() => isAddPending.value || isUpdatePending.value || isDeletePending.value)

const preventCloseWhilePending = usePreventCloseWhilePending(isRequestPending)

// Waits for isRequestPending to turn false and for the next render, so that focusButton doesn't run while the target is
// still disabled or not yet shown. The mutations' callbacks run before isRequestPending turns false
const focusOnceSettled = async (target: WalletsModalFocusTarget) => {
  await until(isRequestPending).toBe(false)
  await nextTick()
  modal.value?.focusButton(target)
}

const endActionAndFocus = (focusTarget: WalletsModalFocusTarget) => {
  currentAction.value = undefined
  focusOnceSettled(focusTarget)
}

watch(currentAction, () => {
  walletName.value = currentAction.value?.action === 'edit' ? currentAction.value.wallet.name : ''
  resetAdd()
  resetUpdate()
  resetDelete()
})

// Keeps an error about the name last submitted from being shown below a different name typed since
watch(walletName, () => {
  resetAdd()
  resetUpdate()
})

const errorKind = computed<WalletsModalErrorKind | undefined>(() => {
  const error = addError.value ?? updateError.value ?? deleteError.value
  if (!error) {
    return undefined
  }
  if (error instanceof ResponseError && error.status === 409) {
    return 'duplicateName'
  }
  if (isNotFound(error)) {
    return 'walletDeleted'
  }
  if (addError.value) {
    return 'addFailed'
  }
  if (updateError.value) {
    return 'updateFailed'
  }
  return 'deleteFailed'
})
</script>

<template>
  <WalletsModal
    ref="modal"
    v-model:current-action="currentAction"
    v-model:wallet-name="walletName"
    :wallets="wallets"
    :is-wallets-pending="isWalletsPending"
    :is-wallets-loading-error="isWalletsLoadingError"
    :is-request-pending="isRequestPending"
    :is-delete-pending="isDeletePending"
    :error-kind="errorKind"
    @add="!isRequestPending && addWallet({ name: walletName })"
    @update="!isRequestPending && updateWallet({ wallet: $event, json: { name: walletName } })"
    @delete="!isRequestPending && deleteWallet($event)"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  />
</template>
