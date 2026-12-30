import { VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_MEMO_LENGTH } from '../../worker/finances/limits'
import { createQueryClient } from '../queryClient'
import { getButtonByText, pressEscape } from '../test/helpers'
import { readJsonBodies, recordSentRequests, server } from '../test/setup'
import type { Category, Transaction, Wallet } from '../types'
import TransactionModalContainer from './TransactionModalContainer.vue'

const expenseCategory: Category = { id: 1, name: 'テスト支出カテゴリ', kind: 'expense', emoji: null }
const incomeCategory: Category = { id: 2, name: 'テスト収入カテゴリ', kind: 'income', emoji: null }
const listedCategories = [expenseCategory, incomeCategory]

const wallet1: Wallet = { id: 1, name: 'テストお財布1' }
const wallet2: Wallet = { id: 2, name: 'テストお財布2' }
const listedWallets = [wallet1, wallet2]

// 1 a.m. on October 1 in Japan time, while it is still September in UTC
const transactionToEdit: Transaction = {
  id: 9,
  occurredAt: '2026-09-30T16:00:00.000Z',
  kind: 'expense',
  amount: 9999,
  pointAmount: 0,
  categoryId: expenseCategory.id,
  walletId: wallet1.id,
  memo: '編集前のテストメモ',
}

const categoriesUrl = '/api/finances/categories'
const walletsUrl = '/api/finances/wallets'
const transactionsUrl = '/api/finances/transactions'
const transactionToEditUrl = `/api/finances/transactions/${transactionToEdit.id}`

type TransactionBody = Omit<Transaction, 'id'>

const chosenCategoryName = (wrapper: ReturnType<typeof mountTransactionModalContainer>) =>
  wrapper.findAll('#transaction-category label')
    .find(label => label.get<HTMLInputElement>('input').element.checked)?.text()

const listedCategoryNames = (wrapper: ReturnType<typeof mountTransactionModalContainer>) =>
  wrapper.findAll('#transaction-category label').map(label => label.text())

const chosenWalletName = (wrapper: ReturnType<typeof mountTransactionModalContainer>) =>
  wrapper.findAll('#transaction-wallet label')
    .find(label => label.get<HTMLInputElement>('input').element.checked)?.text()

const mountTransactionModalContainer = (props: { transaction?: Transaction } = {}, queryClient = createQueryClient()) =>
  mount(TransactionModalContainer, {
    props,
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  })

const fillForm = async (wrapper: ReturnType<typeof mountTransactionModalContainer>) => {
  await wrapper.get('input[value="income"]').setValue()
  await wrapper.get('#transaction-amount').setValue('1111')
  await wrapper.get('#transaction-occurred-at').setValue('2026-09-01T00:00')
  await wrapper.get('#transaction-memo').setValue('テストメモ')
}

const filledFormBody = {
  occurredAt: '2026-08-31T15:00:00.000Z',
  kind: 'income',
  amount: 1111,
  pointAmount: 0,
  categoryId: null,
  walletId: null,
  memo: 'テストメモ',
}

const addedTransaction = { id: 1, ...filledFormBody }

enableAutoUnmount(afterEach)

describe('TransactionModalContainer', () => {
  // 30 seconds into the first minute of September in Japan time, while it is still August in UTC
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-31T15:00:30Z'))
    server.use(http.get(walletsUrl, () => HttpResponse.json([])))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('adding a transaction', () => {
    it('opens as an expense at the current minute in Japan time, with every other field empty', () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer()

      expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
      expect(wrapper.get<HTMLInputElement>('input[value="expense"]').element.checked).toBe(true)
      expect(wrapper.get<HTMLInputElement>('#transaction-amount').element.value).toBe('')
      expect(wrapper.get<HTMLInputElement>('#transaction-occurred-at').element.value).toBe('2026-09-01T00:00')
      expect(chosenCategoryName(wrapper)).toBe('未分類')
      expect(chosenWalletName(wrapper)).toBe('未指定')
      expect(wrapper.get<HTMLTextAreaElement>('#transaction-memo').element.value).toBe('')
    })

    it('marks the chosen kind to take focus when the modal opens', () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer()

      expect(wrapper.findAll('[autofocus]').map(element => element.element))
        .toEqual([wrapper.get('input[value="expense"]').element])
    })

    it('posts the form as a transaction in UTC and closes', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => HttpResponse.json(addedTransaction, { status: 201 })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect(await readJsonBodies(sentRequests, 'POST')).toEqual([filledFormBody])
      expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('stays open with an error when the transaction cannot be added', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get('[role="alert"]').text()).toBe('登録できませんでした。'))
      expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
      expect(wrapper.get<HTMLInputElement>('#transaction-amount').element.value).toBe('1111')
    })
  })

  describe('editing a transaction', () => {
    it('opens with the values of the transaction to edit, its time in Japan time', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
      )
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      expect(wrapper.get('h2').text()).toBe('明細を編集')
      expect(wrapper.get<HTMLInputElement>('input[value="expense"]').element.checked).toBe(true)
      expect(wrapper.get<HTMLInputElement>('#transaction-amount').element.value).toBe('9999')
      expect(wrapper.get<HTMLInputElement>('#transaction-occurred-at').element.value).toBe('2026-10-01T01:00')
      expect(chosenCategoryName(wrapper)).toBe('テスト支出カテゴリ')
      expect(chosenWalletName(wrapper)).toBe('テストお財布1')
      expect(wrapper.get<HTMLTextAreaElement>('#transaction-memo').element.value).toBe('編集前のテストメモ')
    })

    it('puts the form to the transaction to edit in UTC and closes', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(transactionToEditUrl, () => HttpResponse.json({ ...filledFormBody, id: transactionToEdit.id })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })

      await fillForm(wrapper)
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect(await readJsonBodies(sentRequests, 'PUT')).toEqual([{ ...filledFormBody, walletId: wallet1.id }])
      expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('stays open with an error when the transaction to edit cannot be saved', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(transactionToEditUrl, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get('[role="alert"]').text()).toBe('保存できませんでした。'))
      expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
    })

    it('stays open saying so when the transaction to edit was already deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(transactionToEditUrl, () => new HttpResponse(null, { status: 404 })),
      )
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(wrapper.get('[role="alert"]').text()).toBe('この明細はすでに削除されています。'))
      expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
    })
  })

  it('accepts an amount of 0 but not an empty one', async () => {
    server.use(http.get(categoriesUrl, () => delay('infinite')))
    const wrapper = mountTransactionModalContainer()
    const amountInput = wrapper.get<HTMLInputElement>('#transaction-amount')

    expect(amountInput.element.validity.valid).toBe(false)

    await amountInput.setValue('0')

    expect(amountInput.element.validity.valid).toBe(true)
  })

  describe('entering a point amount', () => {
    const transactionWithPoints: Transaction = { ...transactionToEdit, pointAmount: 333 }

    it('replaces the button with an empty, focused input when the button is pressed', async () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer()

      expect(wrapper.find('#transaction-point-amount').exists()).toBe(false)

      await getButtonByText(wrapper, 'ポイント利用を追加').trigger('click')
      await flushPromises()

      const pointAmountInput = wrapper.get<HTMLInputElement>('#transaction-point-amount')
      expect(pointAmountInput.element.value).toBe('')
      expect(document.activeElement).toBe(pointAmountInput.element)
      expect(wrapper.text()).not.toContain('ポイント利用を追加')
    })

    it.each([
      ['the point amount entered', '333', 333],
      ['0 when the input is left empty', '', 0],
    ])('saves %s', async (_, enteredValue, savedPointAmount) => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => HttpResponse.json(addedTransaction, { status: 201 })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer()

      await wrapper.get('#transaction-amount').setValue('1111')
      await getButtonByText(wrapper, 'ポイント利用を追加').trigger('click')
      await wrapper.get('#transaction-point-amount').setValue(enteredValue)
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'POST')).map(body => body.pointAmount))
        .toEqual([savedPointAmount])
    })

    it('accepts a point amount up to the amount', async () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer({ transaction: transactionWithPoints })
      const pointAmountInput = wrapper.get<HTMLInputElement>('#transaction-point-amount')

      await wrapper.get('#transaction-amount').setValue('1111')
      await pointAmountInput.setValue('1111')

      expect(pointAmountInput.element.validity.valid).toBe(true)

      await pointAmountInput.setValue('1112')

      expect(pointAmountInput.element.validity.valid).toBe(false)
    })

    it('shows the point amount of the transaction to edit from the start', () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer({ transaction: transactionWithPoints })

      expect(wrapper.get<HTMLInputElement>('#transaction-point-amount').element.value).toBe('333')
    })

    it('shows the button instead of the input when the transaction to edit used no points', () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })

      expect(wrapper.find('#transaction-point-amount').exists()).toBe(false)
      expect(wrapper.text()).toContain('ポイント利用を追加')
    })

    it('hides the button for income', async () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer()

      await wrapper.get('input[value="income"]').setValue()

      expect(wrapper.text()).not.toContain('ポイント利用を追加')
    })

    it('hides the input for income and brings back the point amount entered when changed back', async () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer({ transaction: transactionWithPoints })

      await wrapper.get('#transaction-point-amount').setValue('444')
      await wrapper.get('input[value="income"]').setValue()

      expect(wrapper.find('#transaction-point-amount').exists()).toBe(false)

      await wrapper.get('input[value="expense"]').setValue()

      expect(wrapper.get<HTMLInputElement>('#transaction-point-amount').element.value).toBe('444')
    })

    it('saves 0 as the point amount when a transaction with points is changed to income', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(transactionToEditUrl, () => HttpResponse.json(transactionToEdit)),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer({ transaction: transactionWithPoints })

      await wrapper.get('input[value="income"]').setValue()
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'PUT')).map(body => body.pointAmount)).toEqual([0])
    })
  })

  describe('choosing a category', () => {
    it('offers no category and only the categories of the chosen kind', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = mountTransactionModalContainer()
      await flushPromises()

      expect(listedCategoryNames(wrapper)).toEqual(['未分類', 'テスト支出カテゴリ'])

      await wrapper.get('input[value="income"]').setValue()

      expect(listedCategoryNames(wrapper)).toEqual(['未分類', 'テスト収入カテゴリ'])
    })

    it('shows the emoji of a category that has one before its name in its chip', async () => {
      const categoryWithEmoji: Category = { id: 3, name: 'テスト絵文字カテゴリ', kind: 'expense', emoji: '🧪' }
      server.use(http.get(categoriesUrl, () => HttpResponse.json([categoryWithEmoji])))
      const wrapper = mountTransactionModalContainer()
      await flushPromises()

      expect(wrapper.findAll('#transaction-category label').map(label => label.text()))
        .toEqual(['未分類', '🧪テスト絵文字カテゴリ'])
    })

    it('saves the category chosen', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => HttpResponse.json(addedTransaction, { status: 201 })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      await flushPromises()
      await wrapper.get(`#transaction-category input[value="${incomeCategory.id}"]`).setValue()
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'POST')).map(body => body.categoryId))
        .toEqual([incomeCategory.id])
    })

    it('shows the category of the transaction to edit as loading until the categories arrive', () => {
      server.use(http.get(categoriesUrl, () => delay('infinite')))
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })

      expect(chosenCategoryName(wrapper)).toBe('読み込み中…')
    })

    it('keeps the category of the transaction to edit and says so when fetching the categories fails', async () => {
      server.use(
        http.get(categoriesUrl, () => new HttpResponse(null, { status: 500 })),
        http.put(transactionToEditUrl, () => HttpResponse.json(transactionToEdit)),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      expect(chosenCategoryName(wrapper)).toBe('選択中のカテゴリ')
      expect(wrapper.text()).toContain('カテゴリを読み込めませんでした。')

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'PUT')).map(body => body.categoryId))
        .toEqual([expenseCategory.id])
    })

    it('takes the transaction out of its category when the kind is changed', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      await wrapper.get('input[value="income"]').setValue()

      expect(chosenCategoryName(wrapper)).toBe('未分類')
    })

    it('brings back the category last chosen under a kind when the kind is changed back', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      await wrapper.get('input[value="income"]').setValue()
      await wrapper.get(`#transaction-category input[value="${incomeCategory.id}"]`).setValue()
      await wrapper.get('input[value="expense"]').setValue()

      expect(chosenCategoryName(wrapper)).toBe('テスト支出カテゴリ')

      await wrapper.get('input[value="income"]').setValue()

      expect(chosenCategoryName(wrapper)).toBe('テスト収入カテゴリ')
    })

    it('shows the category as unknown and saves the one chosen instead when it was already deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
        http.get(categoriesUrl, () => HttpResponse.json([incomeCategory])),
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.put(transactionToEditUrl, () =>
          HttpResponse.json({ error: 'Test conflict error' }, { status: 409 }), { once: true }),
        http.put(transactionToEditUrl, () => HttpResponse.json(transactionToEdit)),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(wrapper.get('[role="alert"]').text())
          .toBe('選んだカテゴリまたはお財布はすでに削除されています。選び直してください。'))
      expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
      expect(chosenCategoryName(wrapper)).toBe('不明なカテゴリ')
      expect(chosenWalletName(wrapper)).toBe('テストお財布1')

      await wrapper.findAll('#transaction-category input')[0].setValue()
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'PUT')).map(body => body.categoryId))
        .toEqual([expenseCategory.id, null])
    })

    it('marks the cached transactions stale when the chosen category was already deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(transactionToEditUrl, () => HttpResponse.json({ error: 'Test category error' }, { status: 409 })),
      )
      const queryClient = createQueryClient()
      const transactionsQueryKey = ['finances', 'transactions', '2026-10']
      queryClient.setQueryData(transactionsQueryKey, [transactionToEdit])
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit }, queryClient)

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(queryClient.getQueryState(transactionsQueryKey)?.isInvalidated).toBe(true))
    })
  })

  describe('choosing a wallet', () => {
    it('offers "未指定" first, then the wallets in the order the API returns them', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
      )
      const wrapper = mountTransactionModalContainer()
      await flushPromises()

      expect(wrapper.findAll('#transaction-wallet label').map(label => label.text()))
        .toEqual(['未指定', 'テストお財布1', 'テストお財布2'])
    })

    it('saves the wallet chosen', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.get(walletsUrl, () => HttpResponse.json(listedWallets)),
        http.post(transactionsUrl, () => HttpResponse.json(addedTransaction, { status: 201 })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      await flushPromises()
      await wrapper.get(`#transaction-wallet input[value="${wallet2.id}"]`).setValue()
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'POST')).map(body => body.walletId))
        .toEqual([wallet2.id])
    })

    it('shows the wallet of the transaction to edit as loading until the wallets arrive', () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.get(walletsUrl, () => delay('infinite')),
      )
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })

      expect(chosenWalletName(wrapper)).toBe('読み込み中…')
    })

    it('keeps the wallet of the transaction to edit and says so when fetching the wallets fails', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.get(walletsUrl, () => new HttpResponse(null, { status: 500 })),
        http.put(transactionToEditUrl, () => HttpResponse.json(transactionToEdit)),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      expect(chosenWalletName(wrapper)).toBe('選択中のお財布')
      expect(wrapper.text()).toContain('お財布を読み込めませんでした。')

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false))
      expect((await readJsonBodies<TransactionBody>(sentRequests, 'PUT')).map(body => body.walletId))
        .toEqual([wallet1.id])
    })

    it('shows the wallet as unknown and keeps the category when the wallet was already deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.get(walletsUrl, () => HttpResponse.json(listedWallets), { once: true }),
        http.get(walletsUrl, () => HttpResponse.json([wallet2])),
        http.put(transactionToEditUrl, () => HttpResponse.json({ error: 'Test conflict error' }, { status: 409 })),
      )
      const wrapper = mountTransactionModalContainer({ transaction: transactionToEdit })
      await flushPromises()

      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(wrapper.get('[role="alert"]').text())
          .toBe('選んだカテゴリまたはお財布はすでに削除されています。選び直してください。'))
      expect(chosenWalletName(wrapper)).toBe('不明なお財布')
      expect(chosenCategoryName(wrapper)).toBe('テスト支出カテゴリ')
    })
  })

  it('marks a memo longer than the limit invalid', async () => {
    server.use(http.get(categoriesUrl, () => delay('infinite')))
    const wrapper = mountTransactionModalContainer()

    await wrapper.get('#transaction-memo').setValue('x'.repeat(MAX_MEMO_LENGTH + 1))

    expect(wrapper.get<HTMLTextAreaElement>('#transaction-memo').element.validationMessage)
      .toBe(`${MAX_MEMO_LENGTH}文字以内で入力してください`)
  })

  describe('while the request is pending', () => {
    it('disables the cancel and close buttons, and marks the submit button disabled without losing focus', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => delay('infinite')),
      )
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      const submitButton = getButtonByText(wrapper, '登録')
      submitButton.element.focus()
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(submitButton.attributes('aria-disabled')).toBe('true')
      expect(document.activeElement).toBe(submitButton.element)
      expect(getButtonByText(wrapper, 'キャンセル').attributes()).toHaveProperty('disabled')
      expect(wrapper.get('button[aria-label="閉じる"]').attributes()).toHaveProperty('disabled')
    })

    it('sends no second request when the form is submitted again', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => delay('infinite')),
      )
      const sentRequests = recordSentRequests()
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(sentRequests.filter(request => request.method === 'POST')).toHaveLength(1)
    })

    it('keeps Escape from closing the modal', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(transactionsUrl, () => delay('infinite')),
      )
      const wrapper = mountTransactionModalContainer()

      await fillForm(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(pressEscape(wrapper.get('dialog').element)).toEqual({ keydownPrevented: true, cancelPrevented: true })
    })
  })

  it('lets Escape close the modal when no request is pending', () => {
    server.use(http.get(categoriesUrl, () => delay('infinite')))
    const wrapper = mountTransactionModalContainer()

    expect(pressEscape(wrapper.get('dialog').element)).toEqual({ keydownPrevented: false, cancelPrevented: false })
  })

  it('closes without saving anything when cancelled', async () => {
    server.use(http.get(categoriesUrl, () => delay('infinite')))
    const sentRequests = recordSentRequests()
    const wrapper = mountTransactionModalContainer()

    await fillForm(wrapper)
    await getButtonByText(wrapper, 'キャンセル').trigger('click')
    await flushPromises()

    expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('closes without saving anything when the close button is pressed', async () => {
    server.use(http.get(categoriesUrl, () => delay('infinite')))
    const sentRequests = recordSentRequests()
    const wrapper = mountTransactionModalContainer()

    await fillForm(wrapper)
    await wrapper.get('button[aria-label="閉じる"]').trigger('click')
    await flushPromises()

    expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
