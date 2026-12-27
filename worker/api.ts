import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { verify } from 'hono/jwt'

import finances from './finances'
import { ANOTHER_USER_ERROR, EXPECTED_USER_HEADER, isAllowedEmail, SESSION_COOKIE } from './session'
import type { AppEnv } from './types'

const api = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE)
    const payload = token && await verify(token, c.env.AUTH_SECRET, 'HS256').catch(() => undefined)
    // Checked on every request so that removing an address from ALLOWED_EMAILS takes effect before the cookie expires
    if (!payload || typeof payload.email !== 'string' || !isAllowedEmail(c.env.ALLOWED_EMAILS, payload.email)) {
      return c.json({ error: 'Unauthorized' }, 401)
    }
    // Rejects the request so that a tab left open on one account doesn't read or save another account's data after that
    // account signs in elsewhere. A request without the header is let through, because the SPA sends its first /api/me
    // before it knows who is signed in.
    // The status is 412 so that the SPA doesn't confuse this rejection with a 409 from an endpoint
    const expectedUser = c.req.header(EXPECTED_USER_HEADER)
    if (expectedUser !== undefined && expectedUser !== payload.sub) {
      return c.json({ error: ANOTHER_USER_ERROR }, 412)
    }

    c.set('user', { id: Number(payload.sub), email: String(payload.email), name: String(payload.name) })
    await next()
  })
  .get('/me', (c) => {
    const { id, email, name } = c.get('user')
    return c.json({ id, email, name })
  })
  .route('/finances', finances)

export type Api = typeof api

export default api
