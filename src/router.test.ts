import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'

import { recordSentRequests, server } from './test/setup'

const alice = { id: 1, email: 'alice@example.com', name: 'Alice' }

const stubSignedIn = () => server.use(http.get('/api/me', () => HttpResponse.json(alice)))
const stubSignedOut = () =>
  server.use(http.get('/api/me', () => HttpResponse.json({ error: 'Unauthorized' }, { status: 401 })))

describe('navigation guard', () => {
  let router: Router

  // The router is a module-level singleton that remembers the last route, so each test starts from a fresh one
  beforeEach(async () => {
    vi.resetModules()
    router = (await import('./router')).default
  })

  it('shows home to a signed-in user', async () => {
    stubSignedIn()

    await router.push('/')

    expect(router.currentRoute.value.name).toBe('home')
  })

  it('fetches the user only once across navigations', async () => {
    stubSignedIn()
    const sentRequests = recordSentRequests()

    await router.push('/')
    await router.push('/login')

    expect(router.currentRoute.value.name).toBe('home')
    expect(sentRequests).toHaveLength(1)
  })

  it('shows the finances page to a signed-in user', async () => {
    stubSignedIn()

    await router.push('/finances')

    expect(router.currentRoute.value.name).toBe('finances')
  })

  it('sends a signed-out user from the finances page to the login screen', async () => {
    stubSignedOut()

    await router.push('/finances')

    expect(router.currentRoute.value.name).toBe('login')
  })

  it('sends a signed-in user away from the login screen', async () => {
    stubSignedIn()

    await router.push('/login')

    expect(router.currentRoute.value.name).toBe('home')
  })

  it('sends a signed-out user to the login screen', async () => {
    stubSignedOut()

    await router.push('/')

    expect(router.currentRoute.value.name).toBe('login')
  })

  it('sends the user to the login screen when the user cannot be fetched', async () => {
    server.use(http.get('/api/me', () => new HttpResponse(null, { status: 500 })))

    await router.push('/')

    expect(router.currentRoute.value.name).toBe('login')
  })

  it('guards an unknown path after redirecting it to home', async () => {
    stubSignedOut()

    await router.push('/no-such-page')

    expect(router.currentRoute.value.name).toBe('login')
  })
})
