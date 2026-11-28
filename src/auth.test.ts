import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { fetchUser, getCachedOrFetchUser } from './auth'
import { currentUser, sessionEnded } from './session'
import { recordSentRequests, server } from './test/setup'

const alice = { id: 1, email: 'alice@example.com', name: 'Alice' }

describe('fetchUser', () => {
  it('returns the signed-in user', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(alice)))

    expect(await fetchUser()).toEqual(alice)
  })

  it('returns null when signed out', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json({ error: 'Unauthorized' }, { status: 401 })))

    expect(await fetchUser()).toBeNull()
  })

  it('throws on a server error', async () => {
    server.use(http.get('/api/me', () => new HttpResponse(null, { status: 500 })))

    await expect(fetchUser()).rejects.toThrow('500')
  })

  it('throws when the request fails', async () => {
    server.use(http.get('/api/me', () => HttpResponse.error()))

    await expect(fetchUser()).rejects.toThrow('fetch failed')
  })
})

describe('getCachedOrFetchUser', () => {
  beforeEach(() => {
    currentUser.value = null
    sessionEnded.value = null
  })

  it('returns the user already fetched without asking again', async () => {
    currentUser.value = alice
    const sentRequests = recordSentRequests()

    expect(await getCachedOrFetchUser()).toEqual(alice)
    expect(sentRequests).toEqual([])
  })

  it('fetches the user when none is known yet', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(alice)))

    expect(await getCachedOrFetchUser()).toEqual(alice)
    expect(currentUser.value).toEqual(alice)
  })

  it('returns null when signed out', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json({ error: 'Unauthorized' }, { status: 401 })))

    expect(await getCachedOrFetchUser()).toBeNull()
    expect(currentUser.value).toBeNull()
  })
})
