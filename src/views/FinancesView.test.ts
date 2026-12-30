import { VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { delay, http, HttpResponse, type HttpResponseResolver } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { createQueryClient } from '../queryClient'
import { getButtonByText } from '../test/helpers'
import { recordSentRequests, server } from '../test/setup'
import type { Category, Transaction, Wallet } from '../types'
import FinancesView from './FinancesView.vue'

const expenseOnOctober1: Transaction = {
  id: 4,
  occurredAt: '2026-10-01T01:00:00.000Z',
  kind: 'expense',
  amount: 4444,
  pointAmount: 0,
  categoryId: null,
  walletId: null,
  memo: 'テストメモ4',
}
const expenseOnSeptember2: Transaction = {
  id: 3,
  occurredAt: '2026-09-02T00:30:00.000Z',
  kind: 'expense',
  amount: 3333,
  pointAmount: 0,
  categoryId: null,
  walletId: null,
  memo: 'テストメモ3',
}
const expenseOnSeptember1: Transaction = {
  id: 2,
  occurredAt: '2026-09-01T03:30:00.000Z',
  kind: 'expense',
  amount: 2222,
  pointAmount: 0,
  categoryId: null,
  walletId: null,
  memo: 'テストメモ2',
}
const incomeAtStartOfSeptember: Transaction = {
  id: 1,
  occurredAt: '2026-08-31T15:00:00.000Z',
  kind: 'income',
  amount: 1111,
  pointAmount: 0,
  categoryId: null,
  walletId: null,
  memo: '',
}

const categoriesUrl = '/api/finances/categories'
const walletsUrl = '/api/finances/wallets'
const transactionsUrl = '/api/finances/transactions'
const expenseOnSeptember1Url = `/api/finances/transactions/${expenseOnSeptember1.id}`

const monthOf = (request: Request) => new URL(request.url).searchParams.get('month')

const isTransactionsRequest = (request: Request) => new URL(request.url).pathname === transactionsUrl

// MSW matches a handler by the path alone, so the stubs below answer a month other than the one the test gives with
// this error, so that a test fetching the wrong month shows an error instead of the transactions. Their first handler
// for the transactions returns nothing for the given month, which passes the request on to the handlers after it
const wrongMonthResponse = () => new HttpResponse(null, { status: 400 })

const stubTransactions = ({ month, transactions, categories = [], wallets = [] }: {
  month: string
  transactions: Transaction[]
  categories?: Category[]
  wallets?: Wallet[]
}) =>
  server.use(
    http.get(categoriesUrl, () => HttpResponse.json(categories)),
    http.get(walletsUrl, () => HttpResponse.json(wallets)),
    http.get(transactionsUrl, ({ request }) => monthOf(request) === month ? undefined : wrongMonthResponse()),
    http.get(transactionsUrl, () => HttpResponse.json(transactions)),
  )

const stubTransactionsFetchedAgain = ({ month, transactionsOnMount, respondWhenFetchedAgain }: {
  month: string
  transactionsOnMount: Transaction[]
  respondWhenFetchedAgain: HttpResponseResolver
}) =>
  server.use(
    http.get(categoriesUrl, () => HttpResponse.json([])),
    http.get(transactionsUrl, ({ request }) => monthOf(request) === month ? undefined : wrongMonthResponse()),
    http.get(transactionsUrl, () => HttpResponse.json(transactionsOnMount), { once: true }),
    http.get(transactionsUrl, respondWhenFetchedAgain),
  )

// A bare router instead of the app's keeps the navigation guard and its request to /api/me out of these tests.
// Mounting after the navigation settles lets the first render already see the query
const mountFinancesViewAt = async (url: string) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/finances', component: FinancesView }],
  })
  await router.push(url)
  const wrapper = mount(FinancesView, {
    attachTo: document.body,
    global: { plugins: [router, [VueQueryPlugin, { queryClient: createQueryClient() }]] },
  })
  await flushPromises()
  return { wrapper, router }
}

enableAutoUnmount(afterEach)

describe('FinancesView', () => {
  // The first minute of September in Japan time, while it is still August in UTC
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-31T15:00:00Z'))
    server.use(http.get(walletsUrl, () => HttpResponse.json([])))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists the transactions of the month in the query under their days', async () => {
    stubTransactions({
      month: '2026-09',
      transactions: [expenseOnSeptember2, expenseOnSeptember1, incomeAtStartOfSeptember],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.get('h1').text()).toBe('家計簿')
    expect(wrapper.get('h2').text()).toBe('2026年9月')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.findAll('section').map(section => [
      section.get('h3').text(),
      section.findAll('section > ul > li').map(row => row.findAll('p, div > span').map(cell => cell.text())),
    ])).toEqual([
      ['9/2(水)', [['テストメモ3', '09:30', '·', '未分類', '−3,333円']]],
      ['9/1(火)', [['テストメモ2', '12:30', '·', '未分類', '−2,222円'], ['00:00', '·', '未分類', '+1,111円']]],
    ])
  })

  it('shows the category of each transaction with its emoji, and 未分類 without an emoji for the others', async () => {
    const testCategory: Category = { id: 1, name: 'テストカテゴリ1', kind: 'expense', emoji: '🧪' }
    stubTransactions({
      month: '2026-09',
      transactions: [{ ...expenseOnSeptember2, categoryId: testCategory.id }, expenseOnSeptember1],
      categories: [testCategory],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('section > ul > li').map(row => [
      row.text().startsWith('🧪'),
      row.findAll('div > span').map(cell => cell.text()),
    ])).toEqual([
      [true, ['09:30', '·', 'テストカテゴリ1', '−3,333円']],
      [false, ['12:30', '·', '未分類', '−2,222円']],
    ])
  })

  it('lists the transactions without category names, and an error, when the categories cannot be fetched', async () => {
    server.use(
      http.get(categoriesUrl, () => new HttpResponse(null, { status: 500 })),
      http.get(transactionsUrl, () => HttpResponse.json([{ ...expenseOnSeptember1, categoryId: 1 }])),
    )

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.get('[role="alert"]').text()).toBe('カテゴリを読み込めませんでした。')
    expect(wrapper.findAll('section > ul > li')
      .map(row => row.findAll('p, div > span').map(cell => cell.text())))
      .toEqual([['テストメモ2', '12:30', '', '−2,222円']])
  })

  it('shows the wallet of each transaction after its category, and nothing for one without a wallet', async () => {
    const testWallet: Wallet = { id: 1, name: 'テストお財布1' }
    stubTransactions({
      month: '2026-09',
      transactions: [{ ...expenseOnSeptember2, walletId: testWallet.id }, expenseOnSeptember1],
      wallets: [testWallet],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('section > ul > li')
      .map(row => row.findAll('p, div > span').map(cell => cell.text())))
      .toEqual([
        ['テストメモ3', '09:30', '·', '未分類', '·', 'テストお財布1', '−3,333円'],
        ['テストメモ2', '12:30', '·', '未分類', '−2,222円'],
      ])
  })

  it('lists the transactions without wallet names, and an error, when the wallets cannot be fetched', async () => {
    stubTransactions({ month: '2026-09', transactions: [{ ...expenseOnSeptember1, walletId: 1 }] })
    server.use(http.get(walletsUrl, () => new HttpResponse(null, { status: 500 })))

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.get('[role="alert"]').text()).toBe('お財布を読み込めませんでした。')
    expect(wrapper.findAll('section > ul > li')
      .map(row => row.findAll('p, div > span').map(cell => cell.text())))
      .toEqual([['テストメモ2', '12:30', '·', '未分類', '−2,222円']])
  })

  it('shows the full amount of each transaction, with the points used only if there are any', async () => {
    stubTransactions({
      month: '2026-09',
      transactions: [{ ...expenseOnSeptember2, pointAmount: 1111 }, expenseOnSeptember1],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('section > ul > li').map(row => row.findAll('li > div > span').map(cell => cell.text())))
      .toEqual([['−3,333円', 'ポイント利用 1,111円'], ['−2,222円']])
  })

  it('shows a zero amount without a sign', async () => {
    stubTransactions({ month: '2026-09', transactions: [{ ...expenseOnSeptember1, amount: 0 }] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.get('section > ul > li').get('li > div > span').text()).toBe('0円')
  })

  it('names each menu button after the time and amount of its transaction', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember1, incomeAtStartOfSeptember] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('[popovertarget]').map(button => button.attributes('aria-label'))).toEqual([
      '9/1(火) 12:30 −2,222円の操作',
      '9/1(火) 00:00 +1,111円の操作',
    ])
  })

  it('colors the amounts of income in the accent color, and not those of expenses', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember1, incomeAtStartOfSeptember] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    const amounts = wrapper.findAll('section > ul > li').map(row => row.get('li > div > span').classes())
    expect(amounts[0]).not.toContain('text-blue-600')
    expect(amounts[1]).toContain('text-blue-600')
  })

  it('shows the balance of each day next to its heading', async () => {
    stubTransactions({
      month: '2026-09',
      transactions: [expenseOnSeptember2, expenseOnSeptember1, incomeAtStartOfSeptember],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('section > div').map(heading => heading.findAll('h3, div > span').map(cell => cell.text())))
      .toEqual([['9/2(水)', 'この日の収支−3,333'], ['9/1(火)', 'この日の収支−1,111']])
  })

  it('subtracts the points used from the expenses in the balance of each day', async () => {
    stubTransactions({ month: '2026-09', transactions: [{ ...expenseOnSeptember2, pointAmount: 1111 }] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.get('section > div > span').text()).toBe('この日の収支−2,222')
  })

  it('sums the income and expenses of the month and their balance', async () => {
    stubTransactions({
      month: '2026-09',
      transactions: [expenseOnSeptember2, expenseOnSeptember1, incomeAtStartOfSeptember],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('dl > div').map(total => [total.get('dt').text(), total.get('dd').text()]))
      .toEqual([
        ['収支', '−4,444円'],
        ['収入', '+1,111円'],
        ['支出', '−5,555円'],
      ])
  })

  it('subtracts the points used from the expenses in the totals of the month', async () => {
    stubTransactions({
      month: '2026-09',
      transactions: [{ ...expenseOnSeptember2, pointAmount: 1111 }, incomeAtStartOfSeptember],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('dl > div').map(total => total.get('dd').text()))
      .toEqual(['−1,111円', '+1,111円', '−2,222円'])
  })

  it('shows a balance of zero without a sign', async () => {
    stubTransactions({
      month: '2026-09',
      transactions: [expenseOnSeptember1, { ...incomeAtStartOfSeptember, amount: expenseOnSeptember1.amount }],
    })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.findAll('dl > div').map(total => total.get('dd').text())).toEqual(['0円', '+2,222円', '−2,222円'])
  })

  it('shows no totals of the month when it has no transactions', async () => {
    stubTransactions({ month: '2026-09', transactions: [] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.find('dl').exists()).toBe(false)
  })

  it('shows no totals of the month when its transactions cannot be fetched', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json([])),
      http.get(transactionsUrl, () => new HttpResponse(null, { status: 500 })),
    )

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.find('dl').exists()).toBe(false)
  })

  it('shows this month in Japan time when the query has no month', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember1] })

    const { wrapper } = await mountFinancesViewAt('/finances')

    expect(wrapper.get('h2').text()).toBe('2026年9月')
    expect(wrapper.findAll('li p').map(memo => memo.text())).toEqual(['テストメモ2'])
  })

  it.each([
    ['an invalid month', '/finances?month=2026-13'],
    ['a month before the year 2000', '/finances?month=1999-12'],
    ['a month after the year 2099', '/finances?month=2100-01'],
    ['a repeated month', '/finances?month=2026-09&month=2026-10'],
    ['a month without a value', '/finances?month'],
  ])('says which months can be shown for %s, without fetching any', async (_, url) => {
    server.use(http.get(categoriesUrl, () => HttpResponse.json([])))
    const sentRequests = recordSentRequests()

    const { wrapper } = await mountFinancesViewAt(url)

    expect(sentRequests.filter(isTransactionsRequest)).toEqual([])
    expect(wrapper.find('h2').exists()).toBe(false)
    expect(wrapper.get('[role="alert"]').text()).toBe('表示できない月が指定されています。2000年1月から2099年12月までの月を指定してください。')
    expect(wrapper.get('[role="alert"] + a').attributes('href')).toBe('/finances')
  })

  it('links to the previous and next months', async () => {
    stubTransactions({ month: '2026-12', transactions: [] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-12')

    expect(wrapper.get('a[aria-label="前の月"]').attributes('href')).toBe('/finances?month=2026-11')
    expect(wrapper.get('a[aria-label="次の月"]').attributes('href')).toBe('/finances?month=2027-01')
  })

  it('links to no month before the year 2000', async () => {
    stubTransactions({ month: '2000-01', transactions: [] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2000-01')

    expect(wrapper.find('a[aria-label="前の月"]').exists()).toBe(false)
    expect(wrapper.get('button[aria-label="前の月"]').attributes()).toHaveProperty('disabled')
    expect(wrapper.get('a[aria-label="次の月"]').attributes('href')).toBe('/finances?month=2000-02')
  })

  it('links to no month after the year 2099', async () => {
    stubTransactions({ month: '2099-12', transactions: [] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2099-12')

    expect(wrapper.get('a[aria-label="前の月"]').attributes('href')).toBe('/finances?month=2099-11')
    expect(wrapper.find('a[aria-label="次の月"]').exists()).toBe(false)
    expect(wrapper.get('button[aria-label="次の月"]').attributes()).toHaveProperty('disabled')
  })

  it('fetches the transactions again when the month changes', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember1] })
    const { wrapper, router } = await mountFinancesViewAt('/finances?month=2026-09')

    stubTransactions({ month: '2026-10', transactions: [expenseOnOctober1] })
    await router.push('/finances?month=2026-10')
    await flushPromises()

    expect(wrapper.get('h2').text()).toBe('2026年10月')
    expect(wrapper.findAll('li p').map(memo => memo.text())).toEqual(['テストメモ4'])
  })

  it('shows the next month once it arrives after leaving a month still loading', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json([])),
      http.get(transactionsUrl, () => delay('infinite')),
    )
    const { wrapper, router } = await mountFinancesViewAt('/finances?month=2026-09')

    stubTransactions({ month: '2026-10', transactions: [expenseOnOctober1] })
    await router.push('/finances?month=2026-10')
    await flushPromises()

    expect(wrapper.findAll('li p').map(memo => memo.text())).toEqual(['テストメモ4'])
  })

  it('aborts the request for a month once another month is shown', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json([])),
      http.get(transactionsUrl, () => delay('infinite')),
    )
    const sentRequests = recordSentRequests()
    const { router } = await mountFinancesViewAt('/finances?month=2026-09')

    await router.push('/finances?month=2026-10')

    await vi.waitFor(() =>
      expect(sentRequests.filter(isTransactionsRequest).map(request => request.signal.aborted)).toEqual([true, false]))
  })

  it('aborts the pending request when the page is left', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json([])),
      http.get(transactionsUrl, () => delay('infinite')),
    )
    const sentRequests = recordSentRequests()
    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    wrapper.unmount()

    await vi.waitFor(() =>
      expect(sentRequests.filter(isTransactionsRequest).map(request => request.signal.aborted)).toEqual([true]))
  })

  it('shows a spinner instead of an empty month while the transactions load', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json([])),
      http.get(transactionsUrl, () => delay('infinite')),
    )

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('この月の明細はありません。')
  })

  it('hides the previous month\'s transactions while the next month loads', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember1] })
    const { wrapper, router } = await mountFinancesViewAt('/finances?month=2026-09')

    server.use(http.get(transactionsUrl, () => delay('infinite')))
    await router.push('/finances?month=2026-10')
    await flushPromises()

    expect(wrapper.get('h2').text()).toBe('2026年10月')
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(wrapper.findAll('li p').map(memo => memo.text())).toEqual([])
  })

  it('says so when the month has no transactions', async () => {
    stubTransactions({ month: '2026-09', transactions: [] })

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.text()).toContain('この月の明細はありません。')
    expect(wrapper.find('section').exists()).toBe(false)
  })

  it('shows an error when the transactions cannot be fetched', async () => {
    server.use(
      http.get(categoriesUrl, () => HttpResponse.json([])),
      http.get(transactionsUrl, () => new HttpResponse(null, { status: 500 })),
    )

    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    expect(wrapper.get('[role="alert"]').text()).toBe('明細を読み込めませんでした。')
  })

  it('opens the category modal from the category button', async () => {
    stubTransactions({ month: '2026-09', transactions: [] })
    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    await getButtonByText(wrapper, 'カテゴリ').trigger('click')

    expect(wrapper.get('#categories-modal-title').text()).toBe('カテゴリ')
  })

  it('opens the wallet modal from the wallet button', async () => {
    stubTransactions({ month: '2026-09', transactions: [] })
    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    await getButtonByText(wrapper, 'お財布を管理').trigger('click')

    expect(wrapper.get('#wallets-modal-title').text()).toBe('お財布')
  })

  it('fetches the month again once a transaction is added from the modal', async () => {
    stubTransactionsFetchedAgain({
      month: '2026-09',
      transactionsOnMount: [],
      respondWhenFetchedAgain: () => HttpResponse.json([expenseOnSeptember1]),
    })
    server.use(http.post(transactionsUrl, () => new HttpResponse(null, { status: 201 })))
    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    await getButtonByText(wrapper, '明細を追加').trigger('click')
    await wrapper.get('#transaction-amount').setValue('2222')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(false))

    expect(wrapper.findAll('li p').map(memo => memo.text())).toEqual(['テストメモ2'])
  })

  it('focuses the menu button of the transaction once a modal from its menu is cancelled', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember2, expenseOnSeptember1] })
    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')
    await getButtonByText(wrapper.get('dialog'), 'キャンセル').trigger('click')

    expect(document.activeElement).toBe(wrapper.get('#transaction-2-menu-button').element)
  })

  it('focuses the menu button of the transaction before opening a modal from its menu', async () => {
    stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember2, expenseOnSeptember1] })
    const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

    await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')

    expect(document.activeElement).toBe(wrapper.get('#transaction-2-menu-button').element)
  })

  describe('editing from the menu', () => {
    it('fetches the month again and removes the modal once a transaction is edited from its menu', async () => {
      stubTransactions({ month: '2026-09', transactions: [expenseOnSeptember2, expenseOnSeptember1] })
      server.use(http.put(expenseOnSeptember1Url, () => HttpResponse.json(expenseOnSeptember1)))
      const sentRequests = recordSentRequests()
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(false))
      expect(sentRequests.filter(isTransactionsRequest)).toHaveLength(2)
    })

    it('focuses the new menu button of an edited transaction once it moves to another day', async () => {
      stubTransactionsFetchedAgain({
        month: '2026-09',
        transactionsOnMount: [expenseOnSeptember2, expenseOnSeptember1],
        respondWhenFetchedAgain: () => HttpResponse.json([
          { ...expenseOnSeptember1, occurredAt: '2026-09-02T01:00:00.000Z' },
          expenseOnSeptember2,
        ]),
      })
      server.use(http.put(expenseOnSeptember1Url, () => HttpResponse.json(expenseOnSeptember1)))
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(false))

      expect(wrapper.findAll('section')).toHaveLength(1)
      expect(document.activeElement).toBe(wrapper.get('#transaction-2-menu-button').element)
    })

    it('focuses the add button once an edited transaction leaves the month', async () => {
      stubTransactionsFetchedAgain({
        month: '2026-09',
        transactionsOnMount: [expenseOnSeptember2, expenseOnSeptember1],
        respondWhenFetchedAgain: () => HttpResponse.json([expenseOnSeptember2]),
      })
      server.use(http.put(expenseOnSeptember1Url, () => HttpResponse.json(expenseOnSeptember1)))
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(false))

      expect(document.activeElement).toBe(getButtonByText(wrapper, '明細を追加').element)
    })

    it('fetches the month again, keeping the buttons disabled, for an already deleted transaction', async () => {
      stubTransactionsFetchedAgain({
        month: '2026-09',
        transactionsOnMount: [expenseOnSeptember2, expenseOnSeptember1],
        respondWhenFetchedAgain: () => delay('infinite'),
      })
      server.use(http.put(expenseOnSeptember1Url, () => new HttpResponse(null, { status: 404 })))
      const sentRequests = recordSentRequests()
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() => expect(sentRequests.filter(isTransactionsRequest)).toHaveLength(2))

      // Compares the months, since the button check below runs before stubTransactionsFetchedAgain answers another
      // month with a 400
      expect(sentRequests.filter(isTransactionsRequest).map(monthOf)).toEqual(['2026-09', '2026-09'])
      expect(getButtonByText(wrapper.get('dialog'), 'キャンセル').attributes()).toHaveProperty('disabled')
    })

    it('focuses the add button once the edit modal is cancelled for a transaction found to be deleted', async () => {
      stubTransactionsFetchedAgain({
        month: '2026-09',
        transactionsOnMount: [expenseOnSeptember2, expenseOnSeptember1],
        respondWhenFetchedAgain: () => HttpResponse.json([expenseOnSeptember2]),
      })
      server.use(http.put(expenseOnSeptember1Url, () => new HttpResponse(null, { status: 404 })))
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '編集').trigger('click')
      await wrapper.get('form').trigger('submit')
      await vi.waitFor(() =>
        expect(getButtonByText(wrapper.get('dialog'), 'キャンセル').attributes()).not.toHaveProperty('disabled'))
      await getButtonByText(wrapper.get('dialog'), 'キャンセル').trigger('click')

      expect(document.activeElement).toBe(getButtonByText(wrapper, '明細を追加').element)
    })
  })

  describe('deleting from the menu', () => {
    it('fetches the month again and removes the modal once a transaction is deleted from its menu', async () => {
      stubTransactionsFetchedAgain({
        month: '2026-09',
        transactionsOnMount: [expenseOnSeptember2, expenseOnSeptember1],
        respondWhenFetchedAgain: () => HttpResponse.json([expenseOnSeptember2]),
      })
      server.use(http.delete(expenseOnSeptember1Url, () => new HttpResponse(null, { status: 204 })))
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '削除').trigger('click')
      await getButtonByText(wrapper.get('dialog'), '削除').trigger('click')

      await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(false))
      expect(wrapper.findAll('li p').map(memo => memo.text())).toEqual(['テストメモ3'])
    })

    it('focuses the add button once a transaction is deleted, since its menu button leaves the list', async () => {
      stubTransactionsFetchedAgain({
        month: '2026-09',
        transactionsOnMount: [expenseOnSeptember2, expenseOnSeptember1],
        respondWhenFetchedAgain: () => HttpResponse.json([expenseOnSeptember2]),
      })
      server.use(http.delete(expenseOnSeptember1Url, () => new HttpResponse(null, { status: 204 })))
      const { wrapper } = await mountFinancesViewAt('/finances?month=2026-09')

      await getButtonByText(wrapper.get('#transaction-2-menu'), '削除').trigger('click')
      await getButtonByText(wrapper.get('dialog'), '削除').trigger('click')
      await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(false))

      expect(document.activeElement).toBe(getButtonByText(wrapper, '明細を追加').element)
    })
  })
})
