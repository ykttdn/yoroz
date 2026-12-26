import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { currentUser, sessionEnded } from '../session'
import { recordSentRequests, server } from '../test/setup'
import AuthenticatedLayoutContainer from './AuthenticatedLayoutContainer.vue'

const alice = { id: 1, email: 'alice@example.com', name: 'Alice' }
const renamedAlice = { ...alice, name: 'テスト変更後ユーザー名' }

// Attached to the document, since showModal() throws for a dialog that is not connected
const mountLayoutContainer = () =>
  mount(AuthenticatedLayoutContainer, {
    attachTo: document.body,
    global: { stubs: { RouterLink: true, RouterView: true } },
  })

// Unmounts the layout after each test so that its visibilitychange listener on the document doesn't send a request
// during a later test. Clearing the body in afterEach removes only the DOM and leaves the layout mounted
enableAutoUnmount(afterEach)

describe('AuthenticatedLayoutContainer', () => {
  beforeEach(() => {
    currentUser.value = alice
  })

  afterEach(() => {
    vi.restoreAllMocks()
    currentUser.value = null
    sessionEnded.value = null
    document.body.innerHTML = ''
  })

  it('shows the new name when the same account comes back with one', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(renamedAlice)))
    const wrapper = mountLayoutContainer()

    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(currentUser.value).toEqual(renamedAlice)
    expect(wrapper.get('header').text()).toContain(renamedAlice.name)
  })

  // Vitest fails the run when a promise is rejected with no handler. The network error below therefore fails the run
  // if the session check on visibilitychange doesn't catch it. The request count makes sure the check was sent, since
  // a check never sent raises no error to catch
  it('ignores a check that cannot reach the server', async () => {
    server.use(http.get('/api/me', () => HttpResponse.error()))
    const sentRequests = recordSentRequests()
    mountLayoutContainer()

    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(sentRequests).toHaveLength(1)
    expect(sessionEnded.value).toBeNull()
  })

  it('does not check the session when the tab is hidden', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(renamedAlice)))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    mountLayoutContainer()

    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(currentUser.value).toEqual(alice)
  })

  it('does not check the session again once it has ended', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(renamedAlice)))
    sessionEnded.value = 'expired'
    mountLayoutContainer()

    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(currentUser.value).toEqual(alice)
  })

  it('stops checking the session once unmounted', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(renamedAlice)))
    mountLayoutContainer().unmount()

    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(currentUser.value).toEqual(alice)
  })

  it('shows no modal while the session is alive', () => {
    const wrapper = mountLayoutContainer()

    expect(wrapper.find('dialog').exists()).toBe(false)
  })

  it('opens a modal linking to the login when the session expires', async () => {
    const wrapper = mountLayoutContainer()

    sessionEnded.value = 'expired'
    await nextTick()

    const dialog = wrapper.get<HTMLDialogElement>('dialog')
    expect(dialog.element.open).toBe(true)
    expect(dialog.get('h2').text()).toBe('ログインが必要です')
    expect(dialog.get('a').attributes('href')).toBe('/auth/google')
  })

  it('opens a modal asking for a reload when another account has signed in', async () => {
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    const wrapper = mountLayoutContainer()

    sessionEnded.value = 'switched'
    await nextTick()

    const dialog = wrapper.get<HTMLDialogElement>('dialog')
    expect(dialog.element.open).toBe(true)
    expect(dialog.get('h2').text()).toBe('別のアカウントでログインされました')
    await dialog.get('button').trigger('click')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('keeps the modal open on Escape', async () => {
    const wrapper = mountLayoutContainer()
    sessionEnded.value = 'expired'
    await nextTick()

    const dialog = wrapper.get<HTMLDialogElement>('dialog')
    const cancel = new Event('cancel', { cancelable: true })
    dialog.element.dispatchEvent(cancel)

    expect(cancel.defaultPrevented).toBe(true)
  })

  it('reopens the modal when the browser closes it anyway', async () => {
    const wrapper = mountLayoutContainer()
    sessionEnded.value = 'expired'
    await nextTick()

    const dialog = wrapper.get<HTMLDialogElement>('dialog')
    dialog.element.close()
    dialog.element.dispatchEvent(new Event('close'))

    expect(dialog.element.open).toBe(true)
  })
})
