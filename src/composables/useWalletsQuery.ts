import { useQuery } from '@tanstack/vue-query'

import { api, ResponseError } from '../api'

export const WALLETS_QUERY_KEY = ['finances', 'wallets']

export const useWalletsQuery = () => useQuery({
  queryKey: WALLETS_QUERY_KEY,
  queryFn: async ({ signal }) => {
    const res = await api.finances.wallets.$get({}, { init: { signal } })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/wallets failed: ${res.status}`, res.status)
    }
    return res.json()
  },
})
