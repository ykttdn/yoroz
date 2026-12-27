<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { useTemplateRef } from 'vue'

import { api, ResponseError } from '../api'
import DeleteTransactionModal from '../components/DeleteTransactionModal.vue'
import { usePreventCloseWhilePending } from '../composables/usePreventCloseWhilePending'
import type { Transaction } from '../types'

const { transaction } = defineProps<{ transaction: Transaction }>()

const emit = defineEmits<{ close: [] }>()

const modal = useTemplateRef('modal')

const queryClient = useQueryClient()

const { mutate, isPending, isError } = useMutation({
  mutationFn: async () => {
    const res = await api.finances.transactions[':id'].$delete({ param: { id: String(transaction.id) } })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/transactions failed: ${res.status}`, res.status)
    }
  },
  // Waits for the list to be fetched again before closing, so that FinancesView doesn't focus a menu button that the
  // fetch then removes, which would leave focus on the body
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: ['finances', 'transactions'] })
    modal.value?.close()
  },
})

const preventCloseWhilePending = usePreventCloseWhilePending(isPending)
</script>

<template>
  <DeleteTransactionModal
    ref="modal"
    :transaction="transaction"
    :is-pending="isPending"
    :is-error="isError"
    @confirm="!isPending && mutate()"
    @cancel="preventCloseWhilePending"
    @close="emit('close')"
  />
</template>
