import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ANOTHER_USER_ERROR, EXPECTED_USER_HEADER } from '../worker/session'
import { api } from './api'
import { currentUser, sessionEnded } from './session'
import { recordSentRequests, server } from './test/setup'

const alice = { id: 1, email: 'alice@example.com', name: 'Alice' }

describe('api', () => {
  beforeEach(() => {
    currentUser.value = alice
  })

  afterEach(() => {
    sessionEnded.value = null
  })

  it('flags the session as expired when a signed-in request is unauthorized', async () => {
    server.use(http.get('/api/finances/transactions', () =>
      HttpResponse.json({ error: 'Unauthorized' }, { status: 401 })))

    await api.finances.transactions.$get({ query: { month: '2026-10' } })

    expect(sessionEnded.value).toBe('expired')
    expect(currentUser.value).toEqual(alice)
  })

  it('leaves the session alone when no one has signed in yet', async () => {
    currentUser.value = null
    server.use(http.get('/api/me', () => HttpResponse.json({ error: 'Unauthorized' }, { status: 401 })))

    await api.me.$get()

    expect(sessionEnded.value).toBeNull()
  })

  it('flags the session as switched when the Worker reports another user', async () => {
    server.use(http.get('/api/finances/transactions', () =>
      HttpResponse.json({ error: ANOTHER_USER_ERROR }, { status: 409 })))

    const res = await api.finances.transactions.$get({ query: { month: '2026-10' } })

    expect(sessionEnded.value).toBe('switched')
    expect(await res.json()).toEqual({ error: ANOTHER_USER_ERROR })
  })

  it('leaves the session alone on any other conflict', async () => {
    server.use(http.get('/api/finances/transactions', () =>
      HttpResponse.json({ error: 'Already exists' }, { status: 409 })))

    await api.finances.transactions.$get({ query: { month: '2026-10' } })

    expect(sessionEnded.value).toBeNull()
  })

  it('names the signed-in user to the Worker', async () => {
    server.use(http.get('/api/finances/transactions', () => HttpResponse.json([])))
    const sentRequests = recordSentRequests()

    await api.finances.transactions.$get({ query: { month: '2026-10' } })

    expect(sentRequests.map(request => request.headers.get(EXPECTED_USER_HEADER))).toEqual([String(alice.id)])
  })

  it('names no user before sign-in', async () => {
    currentUser.value = null
    server.use(http.get('/api/me', () => HttpResponse.json(alice)))
    const sentRequests = recordSentRequests()

    await api.me.$get()

    expect(sentRequests.map(request => request.headers.has(EXPECTED_USER_HEADER))).toEqual([false])
  })

  it.each([200, 500])('leaves the session alone on a %i response', async (status) => {
    server.use(http.get('/api/finances/transactions', () => HttpResponse.json([], { status })))

    await api.finances.transactions.$get({ query: { month: '2026-10' } })

    expect(sessionEnded.value).toBeNull()
  })
})
