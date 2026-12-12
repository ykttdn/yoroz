import { VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MAX_CATEGORY_NAME_LENGTH } from '../../worker/finances/limits'
import { createQueryClient } from '../queryClient'
import { getButtonByText, pressEscape } from '../test/helpers'
import { readJsonBodies, recordSentRequests, server } from '../test/setup'
import type { Category } from '../types'
import CategoriesModal from './CategoriesModal.vue'

const expenseCategory1: Category = { id: 1, name: 'テスト支出カテゴリ1', kind: 'expense', emoji: '🧪' }
const incomeCategory: Category = { id: 2, name: 'テスト収入カテゴリ', kind: 'income', emoji: null }
const expenseCategory2: Category = { id: 3, name: 'テスト支出カテゴリ2', kind: 'expense', emoji: null }
const listedCategories = [expenseCategory1, incomeCategory, expenseCategory2]

const categoriesUrl = '/api/finances/categories'
const expenseCategory1Url = `/api/finances/categories/${expenseCategory1.id}`

const duplicateNameResponse = () => HttpResponse.json({ error: 'Test duplicate error' }, { status: 409 })

const mountCategoriesModal = async (queryClient = createQueryClient()) => {
  const wrapper = mount(CategoriesModal, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  })
  await flushPromises()
  return wrapper
}

const listedNames = (wrapper: Awaited<ReturnType<typeof mountCategoriesModal>>) =>
  wrapper.findAll('li > span').map(name => name.text())

enableAutoUnmount(afterEach)

describe('CategoriesModal', () => {
  it('lists the expense categories first and the income categories once the income tab is chosen', async () => {
    server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
    const wrapper = await mountCategoriesModal()

    expect(listedNames(wrapper)).toEqual(['テスト支出カテゴリ1', 'テスト支出カテゴリ2'])

    await wrapper.get('input[value="income"]').setValue()

    expect(listedNames(wrapper)).toEqual(['テスト収入カテゴリ'])
  })

  it('marks the chosen kind to take focus when the modal opens', async () => {
    server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
    const wrapper = await mountCategoriesModal()

    expect(wrapper.findAll('[autofocus]').map(element => element.element))
      .toEqual([wrapper.get('input[value="expense"]').element])
  })

  it('says the categories could not be loaded, rather than that there are none, when fetching them fails', async () => {
    server.use(http.get(categoriesUrl, () => new HttpResponse(null, { status: 500 })))
    const wrapper = await mountCategoriesModal()

    expect(wrapper.get('[role="alert"]').text()).toBe('カテゴリを読み込めませんでした。')
    expect(wrapper.text()).not.toContain('カテゴリはありません。')
    expect(wrapper.text()).not.toContain('カテゴリを追加')
  })

  it('keeps listing the categories and the open input when fetching them again fails', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
      http.get(categoriesUrl, () => new HttpResponse(null, { status: 500 })),
      http.post(categoriesUrl, () =>
        HttpResponse.json({ id: 4, name: 'テスト追加カテゴリ', kind: 'expense' }, { status: 201 })),
    )
    const sentRequests = recordSentRequests()
    const wrapper = await mountCategoriesModal()

    await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
    await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('テスト追加カテゴリ')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() =>
      expect(wrapper.get<HTMLInputElement>('[aria-label="新しいカテゴリの名前"]').element.value).toBe(''))

    expect(sentRequests.map(request => request.method)).toEqual(['GET', 'POST', 'GET'])
    expect(listedNames(wrapper)).toEqual(['テスト支出カテゴリ1', 'テスト支出カテゴリ2'])
    expect(wrapper.find('[aria-label="新しいカテゴリの名前"]').exists()).toBe(true)
  })

  describe('adding a category', () => {
    it('shows an input below the list once the add button is pressed', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = await mountCategoriesModal()

      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')

      expect(wrapper.findAll('li').at(-1)?.find('[aria-label="新しいカテゴリの名前"]').exists()).toBe(true)
    })

    it('marks a name longer than the limit invalid', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = await mountCategoriesModal()

      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
      await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('x'.repeat(MAX_CATEGORY_NAME_LENGTH + 1))

      expect(wrapper.get<HTMLInputElement>('[aria-label="新しいカテゴリの名前"]').element.validationMessage)
        .toBe(`${MAX_CATEGORY_NAME_LENGTH}文字以内で入力してください`)
    })

    it('posts the name with the kind of the chosen tab, then empties the input and keeps it open', async () => {
      const addedCategory: Category = { id: 4, name: 'テスト追加カテゴリ', kind: 'income', emoji: null }
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
        http.get(categoriesUrl, () => HttpResponse.json([...listedCategories, addedCategory])),
        http.post(categoriesUrl, () => HttpResponse.json(addedCategory, { status: 201 })),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountCategoriesModal()

      await wrapper.get('input[value="income"]').setValue()
      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
      await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('テスト追加カテゴリ')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(wrapper.get<HTMLInputElement>('[aria-label="新しいカテゴリの名前"]').element.value).toBe(''))
      expect(await readJsonBodies(sentRequests, 'POST')).toEqual([{ name: 'テスト追加カテゴリ', kind: 'income' }])
      expect(listedNames(wrapper)).toEqual(['テスト収入カテゴリ', 'テスト追加カテゴリ'])
    })

    it('keeps the name in the input and says so when a category with the name already exists', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(categoriesUrl, duplicateNameResponse),
      )
      const wrapper = await mountCategoriesModal()

      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
      await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('テスト支出カテゴリ1')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('同じ名前のカテゴリがすでにあります。')
      expect(wrapper.get<HTMLInputElement>('[aria-label="新しいカテゴリの名前"]').element.value)
        .toBe('テスト支出カテゴリ1')
    })

    it('hides the error once the name is edited after adding failed', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(categoriesUrl, duplicateNameResponse),
      )
      const wrapper = await mountCategoriesModal()

      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
      await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('テスト支出カテゴリ1')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('テスト追加カテゴリ')

      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    })

    it('shows an error when the category cannot be added', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.post(categoriesUrl, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = await mountCategoriesModal()

      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
      await wrapper.get('[aria-label="新しいカテゴリの名前"]').setValue('テスト追加カテゴリ')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('追加できませんでした。')
    })

    it('hides the input and focuses the add button once adding is cancelled', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = await mountCategoriesModal()

      await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
      await wrapper.get('[aria-label="キャンセル"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[aria-label="新しいカテゴリの名前"]').exists()).toBe(false)
      expect(document.activeElement).toBe(getButtonByText(wrapper, 'カテゴリを追加').element)
    })
  })

  describe('renaming a category', () => {
    it('turns the row into an input holding the current name once its pen button is pressed', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')

      expect(wrapper.get<HTMLInputElement>('[aria-label="テスト支出カテゴリ1の新しい名前"]').element.value)
        .toBe('テスト支出カテゴリ1')
    })

    it('puts the new name, then lists the renamed category in place of the input and focuses its pen', async () => {
      const renamedCategory: Category = { ...expenseCategory1, name: 'テスト変更後カテゴリ' }
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
        http.get(categoriesUrl, () => HttpResponse.json([renamedCategory, incomeCategory, expenseCategory2])),
        http.put(expenseCategory1Url, () => HttpResponse.json(renamedCategory)),
      )
      const sentRequests = recordSentRequests()
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="テスト支出カテゴリ1の新しい名前"]').setValue('テスト変更後カテゴリ')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(wrapper.get('[aria-label="テスト変更後カテゴリの名前を変更"]').element))
      expect(await readJsonBodies(sentRequests, 'PUT')).toEqual([{ name: 'テスト変更後カテゴリ' }])
      expect(wrapper.find('input[type="text"]').exists()).toBe(false)
      expect(listedNames(wrapper)).toEqual(['テスト変更後カテゴリ', 'テスト支出カテゴリ2'])
    })

    it('keeps the input open and says so when a category with the new name already exists', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(expenseCategory1Url, duplicateNameResponse),
      )
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="テスト支出カテゴリ1の新しい名前"]').setValue('テスト支出カテゴリ2')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('同じ名前のカテゴリがすでにあります。')
      expect(wrapper.find('[aria-label="テスト支出カテゴリ1の新しい名前"]').exists()).toBe(true)
    })

    it('hides the error once the name is edited after renaming failed', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(expenseCategory1Url, duplicateNameResponse),
      )
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="テスト支出カテゴリ1の新しい名前"]').setValue('テスト支出カテゴリ2')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('[aria-label="テスト支出カテゴリ1の新しい名前"]').setValue('テスト変更後カテゴリ')

      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    })

    it('says so, stops listing the category and focuses the add button when it was already deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
        http.get(categoriesUrl, () => HttpResponse.json([incomeCategory, expenseCategory2])),
        http.put(expenseCategory1Url, () => new HttpResponse(null, { status: 404 })),
      )
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(getButtonByText(wrapper, 'カテゴリを追加').element))
      expect(wrapper.get('[role="alert"]').text()).toBe('このカテゴリはすでに削除されています。')
      expect(listedNames(wrapper)).toEqual(['テスト支出カテゴリ2'])
    })

    it('shows an error when the category cannot be renamed', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.put(expenseCategory1Url, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('名前を変更できませんでした。')
    })

    it('puts the row back and focuses its pen button once renaming is cancelled', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const sentRequests = recordSentRequests()
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').trigger('click')
      await wrapper.get('[aria-label="キャンセル"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('input[type="text"]').exists()).toBe(false)
      expect(document.activeElement).toBe(wrapper.get('[aria-label="テスト支出カテゴリ1の名前を変更"]').element)
      expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    })
  })

  describe('deleting a category', () => {
    it('asks for confirmation in the row with its cancel button focused, without deleting yet', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const sentRequests = recordSentRequests()
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain('「テスト支出カテゴリ1」を削除しますか？')
      expect(document.activeElement).toBe(getButtonByText(wrapper, 'キャンセル').element)
      expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    })

    it('deletes the category once confirmed, stops listing it and focuses the add button', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
        http.get(categoriesUrl, () => HttpResponse.json([incomeCategory, expenseCategory2])),
        http.delete(expenseCategory1Url, () => new HttpResponse(null, { status: 204 })),
      )
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
      await getButtonByText(wrapper, '削除').trigger('click')

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(getButtonByText(wrapper, 'カテゴリを追加').element))
      expect(listedNames(wrapper)).toEqual(['テスト支出カテゴリ2'])
    })

    it('marks the cached transactions stale once the category is deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories), { once: true }),
        http.get(categoriesUrl, () => HttpResponse.json([incomeCategory, expenseCategory2])),
        http.delete(expenseCategory1Url, () => new HttpResponse(null, { status: 204 })),
      )
      const queryClient = createQueryClient()
      const transactionsQueryKey = ['finances', 'transactions', '2026-09']
      queryClient.setQueryData(transactionsQueryKey, [])
      const wrapper = await mountCategoriesModal(queryClient)

      await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
      await getButtonByText(wrapper, '削除').trigger('click')
      await flushPromises()

      expect(queryClient.getQueryState(transactionsQueryKey)?.isInvalidated).toBe(true)
    })

    it('keeps the confirmation with its cancel button focused when the category cannot be deleted', async () => {
      server.use(
        http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
        http.delete(expenseCategory1Url, () => new HttpResponse(null, { status: 500 })),
      )
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
      await getButtonByText(wrapper, '削除').trigger('click')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toBe('削除できませんでした。')
      expect(wrapper.text()).toContain('「テスト支出カテゴリ1」を削除しますか？')
      expect(document.activeElement).toBe(getButtonByText(wrapper, 'キャンセル').element)
    })

    it('puts the row back without deleting and focuses its trash button once confirmation is cancelled', async () => {
      server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
      const sentRequests = recordSentRequests()
      const wrapper = await mountCategoriesModal()

      await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
      await getButtonByText(wrapper, 'キャンセル').trigger('click')
      await flushPromises()

      expect(wrapper.text()).not.toContain('を削除しますか？')
      expect(document.activeElement).toBe(wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').element)
      expect(sentRequests.filter(request => request.method !== 'GET')).toEqual([])
    })
  })

  it('stops showing an error once its row is closed', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
      http.delete(expenseCategory1Url, () => new HttpResponse(null, { status: 500 })),
    )
    const wrapper = await mountCategoriesModal()

    await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
    await getButtonByText(wrapper, '削除').trigger('click')
    await flushPromises()
    await getButtonByText(wrapper, 'キャンセル').trigger('click')

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('closes the open row when another tab is chosen', async () => {
    server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
    const wrapper = await mountCategoriesModal()

    await getButtonByText(wrapper, 'カテゴリを追加').trigger('click')
    await wrapper.get('input[value="income"]').setValue()

    expect(wrapper.find('[aria-label="新しいカテゴリの名前"]').exists()).toBe(false)
  })

  it('keeps Escape from closing the modal while a request is pending', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json(listedCategories)),
      http.delete(expenseCategory1Url, () => delay('infinite')),
    )
    const wrapper = await mountCategoriesModal()

    await wrapper.get('[aria-label="テスト支出カテゴリ1を削除"]').trigger('click')
    await getButtonByText(wrapper, '削除').trigger('click')
    await flushPromises()

    expect(pressEscape(wrapper.get('dialog').element)).toEqual({ keydownPrevented: true, cancelPrevented: true })
  })

  it('closes when the close button is pressed', async () => {
    server.use(http.get(categoriesUrl, () => HttpResponse.json(listedCategories)))
    const wrapper = await mountCategoriesModal()

    await wrapper.get('[aria-label="閉じる"]').trigger('click')

    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
