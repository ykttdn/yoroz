import { VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '../queryClient'
import { getButtonByText, pressEscape } from '../test/helpers'
import { recordSentRequests, server } from '../test/setup'
import type { Transaction } from '../types'
import DeleteTransactionModalContainer from './DeleteTransactionModalContainer.vue'

const transactionToDelete: Transaction = {
  id: 9,
  occurredAt: '2026-08-31T15:00:00.000Z',
  kind: 'expense',
  amount: 9999,
  categoryId: null,
  memo: 'テストメモ',
}

const transactionToDeleteUrl = `/api/finances/transactions/${transactionToDelete.id}`

const mountDeleteTransactionModalContainer = () =>
  mount(DeleteTransactionModalContainer, {
    props: { transaction: transactionToDelete },
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient: createQueryClient() }]] },
  })

enableAutoUnmount(afterEach)

describe('DeleteTransactionModalContainer', () => {
  it('deletes the transaction and closes', async () => {
    server.use(http.delete(transactionToDeleteUrl, () => new HttpResponse(null, { status: 204 })))
    const sentRequests = recordSentRequests()
    const wrapper = mountDeleteTransactionModalContainer()

    await getButtonByText(wrapper, '削除').trigger('click')

    await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
    expect(sentRequests.map(request => request.method)).toEqual(['DELETE'])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('stays open with an error and focuses the cancel button when the transaction cannot be deleted', async () => {
    server.use(http.delete(transactionToDeleteUrl, () => new HttpResponse(null, { status: 500 })))
    const wrapper = mountDeleteTransactionModalContainer()

    await getButtonByText(wrapper, '削除').trigger('click')

    await vi.waitFor(() => expect(wrapper.get('[role="alert"]').text()).toBe('削除できませんでした。'))
    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
    expect(document.activeElement).toBe(getButtonByText(wrapper, 'キャンセル').element)
  })

  it('keeps Escape from closing the modal while the request is pending', async () => {
    server.use(http.delete(transactionToDeleteUrl, () => delay('infinite')))
    const wrapper = mountDeleteTransactionModalContainer()

    await getButtonByText(wrapper, '削除').trigger('click')
    await flushPromises()

    expect(pressEscape(wrapper.get('dialog').element)).toEqual({ keydownPrevented: true, cancelPrevented: true })
  })

  it('closes without sending anything when cancelled', async () => {
    const sentRequests = recordSentRequests()
    const wrapper = mountDeleteTransactionModalContainer()

    await getButtonByText(wrapper, 'キャンセル').trigger('click')
    await flushPromises()

    expect(sentRequests).toEqual([])
    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
