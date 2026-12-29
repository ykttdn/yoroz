import { VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MAX_WALLET_NAME_LENGTH } from '../../worker/finances/limits'
import { createQueryClient } from '../queryClient'
import { getButtonByText, pressEscape } from '../test/helpers'
import { readJsonBodies, recordSentRequests, server } from '../test/setup'
import type { Wallet } from '../types'
import WalletsModalContainer from './WalletsModalContainer.vue'

const wallet1: Wallet = { id: 1, name: 'テストお財布1' }
const wallet2: Wallet = { id: 2, name: 'テストお財布2' }
const listedWallets = [wallet1, wallet2]

const walletsUrl = '/api/finances/wallets'
const wallet1Url = `/api/finances/wallets/${wallet1.id}`

const duplicateNameResponse = () => HttpResponse.json({ error: 'Test duplicate error' }, { status: 409 })

const mountWalletsModalContainer = async (queryClient = createQueryClient()) => {
  const wrapper = mount(WalletsModalContainer, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  })
  await flushPromises()
  return wrapper
}

const listedNames = (wrapper: Awaited<ReturnType<typeof mountWalletsModalContainer>>) =>
  wrapper.findAll('li > span').map(name => name.text())

enableAutoUnmount(afterEach)

describe('WalletsModalContainer', () => {
  it('lists the wallets', async () => {
    server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
    const wrapper = await mountWalletsModalContainer()

    expect(listedNames(wrapper)).toEqual(['テストお財布1', 'テストお財布2'])
  })

  it('says the wallets could not be loaded, rather than that there are none, when fetching them fails', async () => {
    server.use(http.get(walletsUrl, () => new HttpResponse(null, { status: 500 })))
    const wrapper = await mountWalletsModalContainer()

    expect(wrapper.get('[role="alert"]').text()).toBe('お財布を読み込めませんでした。')
    expect(wrapper.text()).not.toContain('お財布はありません。')
    expect(wrapper.text()).not.toContain('お財布を追加')
  })

  it('keeps listing the wallets and the open input when fetching them again fails', async () => {
    server.use(
      http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
      http.get(walletsUrl, () => new HttpResponse(null, { status: 500 })),
      http.post(walletsUrl, () => HttpResponse.json({ id: 3, name: 'テスト追加お財布' }, { status: 201 })),
    )
    const sentRequests = recordSentRequests()
    const wrapper = await mountWalletsModalContainer()

    await getButtonByText(wrapper, 'お財布を追加').trigger('click')
    await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テスト追加お財布')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() =>
      expect(wrapper.get<HTMLInputElement>('[aria-label="新しいお財布の名前"]').element.value).toBe(''))

    expect(sentRequests.map(request => request.method)).toEqual(['GET', 'POST', 'GET'])
    expect(listedNames(wrapper)).toEqual(['テストお財布1', 'テストお財布2'])
    expect(wrapper.find('[aria-label="新しいお財布の名前"]').exists()).toBe(true)
  })

  describe('adding a wallet', () => {
    it('shows an input below the list once the add button is pressed', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')

      expect(wrapper.findAll('li').at(-1)?.find('[aria-label="新しいお財布の名前"]').exists()).toBe(true)
    })

    it('marks a name longer than the limit invalid', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('x'.repeat(MAX_WALLET_NAME_LENGTH + 1))

      expect(wrapper.get<HTMLInputElement>('[aria-label="新しいお財布の名前"]').element.validationMessage)
        .toBe(`${MAX_WALLET_NAME_LENGTH}文字以内で入力してください`)
    })

    it('posts the name, then lists the added wallet, empties the input and keeps it open', async () => {
      const addedWallet: Wallet = { id: 3, name: 'テスト追加お財布' }
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
        http.get(walletsUrl, () => HttpResponse.json([...listedWallets, addedWallet])),
        http.post(walletsUrl, () => HttpResponse.json(addedWallet, { status: 201 })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テスト追加お財布')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(wrapper.get<HTMLInputElement>('[aria-label="新しいお財布の名前"]').element.value).toBe(''))
      expect(await readJsonBodies(sentRequests, 'POST')).toEqual([{ name: 'テスト追加お財布' }])
      expect(listedNames(wrapper)).toEqual(['テストお財布1', 'テストお財布2', 'テスト追加お財布'])
    })

    it('keeps the name in the input and says so when a wallet with the name already exists', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.post(walletsUrl, duplicateNameResponse),
      )
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テストお財布1')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('同じ名前のお財布がすでにあります。')
      expect(wrapper.get<HTMLInputElement>('[aria-label="新しいお財布の名前"]').element.value).toBe('テストお財布1')
    })

    it('hides the error once the name is edited after adding failed', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.post(walletsUrl, duplicateNameResponse),
      )
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テストお財布1')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テスト追加お財布')

      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    })

    it('shows an error when the wallet cannot be added', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.post(walletsUrl, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テスト追加お財布')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('追加できませんでした。')
    })

    it('sends no second request when the form is submitted again while adding is pending', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.post(walletsUrl, () => delay('infinite')),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="新しいお財布の名前"]').setValue('テスト追加お財布')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(sentRequests.filter(request => request.method === 'POST')).toHaveLength(1)
    })

    it('hides the input and focuses the add button once adding is cancelled', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const wrapper = await mountWalletsModalContainer()

      await getButtonByText(wrapper, 'お財布を追加').trigger('click')
      await wrapper.get('[aria-label="キャンセル"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[aria-label="新しいお財布の名前"]').exists()).toBe(false)
      expect(document.activeElement).toBe(getButtonByText(wrapper, 'お財布を追加').element)
    })
  })

  describe('renaming a wallet', () => {
    it('turns the row into an input holding the current name once its pen button is pressed', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')

      expect(wrapper.get<HTMLInputElement>('[aria-label="テストお財布1の新しい名前"]').element.value)
        .toBe('テストお財布1')
    })

    it('puts the new name, then lists the renamed wallet in place of the input and focuses its pen', async () => {
      const renamedWallet: Wallet = { ...wallet1, name: 'テスト変更後お財布' }
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
        http.get(walletsUrl, () => HttpResponse.json([renamedWallet, wallet2])),
        http.put(wallet1Url, () => HttpResponse.json(renamedWallet)),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="テストお財布1の新しい名前"]').setValue('テスト変更後お財布')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(wrapper.get('[aria-label="テスト変更後お財布の名前を変更"]').element))
      expect(await readJsonBodies(sentRequests, 'PUT')).toEqual([{ name: 'テスト変更後お財布' }])
      expect(wrapper.find('input').exists()).toBe(false)
      expect(listedNames(wrapper)).toEqual(['テスト変更後お財布', 'テストお財布2'])
    })

    it('keeps the input open and says so when a wallet with the new name already exists', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.put(wallet1Url, duplicateNameResponse),
      )
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="テストお財布1の新しい名前"]').setValue('テストお財布2')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('同じ名前のお財布がすでにあります。')
      expect(wrapper.find('[aria-label="テストお財布1の新しい名前"]').exists()).toBe(true)
    })

    it('hides the error once the name is edited after renaming failed', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.put(wallet1Url, duplicateNameResponse),
      )
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="テストお財布1の新しい名前"]').setValue('テストお財布2')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
      await wrapper.get('[aria-label="テストお財布1の新しい名前"]').setValue('テスト変更後お財布')

      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    })

    it('says so, stops listing the wallet and focuses the add button when it was already deleted', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
        http.get(walletsUrl, () => HttpResponse.json([wallet2])),
        http.put(wallet1Url, () => new HttpResponse(null, { status: 404 })),
      )
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(getButtonByText(wrapper, 'お財布を追加').element))
      expect(wrapper.get('[role="alert"]').text()).toBe('このお財布はすでに削除されています。')
      expect(listedNames(wrapper)).toEqual(['テストお財布2'])
    })

    it('shows an error when the new name cannot be saved', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.put(wallet1Url, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('変更を保存できませんでした。')
    })

    it('sends no second request when the form is submitted again while renaming is pending', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.put(wallet1Url, () => delay('infinite')),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(sentRequests.filter(request => request.method === 'PUT')).toHaveLength(1)
    })

    it('puts the row back and focuses its pen button once renaming is cancelled', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="キャンセル"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('input').exists()).toBe(false)
      expect(document.activeElement).toBe(wrapper.get('[aria-label="テストお財布1の名前を変更"]').element)
      expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    })
  })

  describe('deleting a wallet', () => {
    it('asks for confirmation in the row with its cancel button focused, without deleting yet', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain('「テストお財布1」を削除しますか？')
      expect(document.activeElement).toBe(getButtonByText(wrapper, 'キャンセル').element)
      expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    })

    it('deletes the wallet once confirmed, stops listing it and focuses the add button', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
        http.get(walletsUrl, () => HttpResponse.json([wallet2])),
        http.delete(wallet1Url, () => new HttpResponse(null, { status: 204 })),
      )
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
      await getButtonByText(wrapper, '削除').trigger('click')

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(getButtonByText(wrapper, 'お財布を追加').element))
      expect(listedNames(wrapper)).toEqual(['テストお財布2'])
    })

    it('marks the cached transactions stale once the wallet is deleted', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
        http.get(walletsUrl, () => HttpResponse.json([wallet2])),
        http.delete(wallet1Url, () => new HttpResponse(null, { status: 204 })),
      )
      const queryClient = createQueryClient()
      const transactionsQueryKey = ['finances', 'transactions', '2026-09']
      queryClient.setQueryData(transactionsQueryKey, [])
      const wrapper = await mountWalletsModalContainer(queryClient)

      await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
      await getButtonByText(wrapper, '削除').trigger('click')
      await flushPromises()

      expect(queryClient.getQueryState(transactionsQueryKey)?.isInvalidated).toBe(true)
    })

    it('keeps the confirmation with its delete button focused when the wallet cannot be deleted', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.delete(wallet1Url, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
      getButtonByText(wrapper, '削除').element.focus()
      await getButtonByText(wrapper, '削除').trigger('click')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('削除できませんでした。')
      expect(wrapper.text()).toContain('「テストお財布1」を削除しますか？')
      expect(document.activeElement).toBe(getButtonByText(wrapper, '削除').element)
    })

    it('sends no second request when the delete button is pressed again while deleting is pending', async () => {
      server.use(
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.delete(wallet1Url, () => delay('infinite')),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
      await getButtonByText(wrapper, '削除').trigger('click')
      await flushPromises()
      await getButtonByText(wrapper, '削除').trigger('click')
      await flushPromises()

      expect(sentRequests.filter(request => request.method === 'DELETE')).toHaveLength(1)
    })

    it('puts the row back without deleting and focuses its trash button once confirmation is cancelled', async () => {
      server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
      const sentRequests = recordSentRequests()
      const wrapper = await mountWalletsModalContainer()

      await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
      await getButtonByText(wrapper, 'キャンセル').trigger('click')
      await flushPromises()

      expect(wrapper.text()).not.toContain('を削除しますか？')
      expect(document.activeElement).toBe(wrapper.get('[aria-label="テストお財布1を削除"]').element)
      expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    })
  })

  it('stops showing an error once its row is closed', async () => {
    server.use(
      http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
      http.delete(wallet1Url, () => new HttpResponse(null, { status: 500 })),
    )
    const wrapper = await mountWalletsModalContainer()

    await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
    await getButtonByText(wrapper, '削除').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    await getButtonByText(wrapper, 'キャンセル').trigger('click')

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('keeps Escape from closing the modal while a request is pending', async () => {
    server.use(
      http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
      http.delete(wallet1Url, () => delay('infinite')),
    )
    const wrapper = await mountWalletsModalContainer()

    await wrapper.get('[aria-label="テストお財布1を削除"]').trigger('click')
    await getButtonByText(wrapper, '削除').trigger('click')
    await flushPromises()

    expect(pressEscape(wrapper.get('dialog').element)).toEqual({ keydownPrevented: true, cancelPrevented: true })
  })

  it('closes when the close button is pressed', async () => {
    server.use(http.get(walletsUrl, () => HttpResponse.json(listedWallets)))
    const wrapper = await mountWalletsModalContainer()

    await wrapper.get('[aria-label="閉じる"]').trigger('click')

    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
