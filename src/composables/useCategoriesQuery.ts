import { useQuery } from '@tanstack/vue-query'

import { api, ResponseError } from '../api'

export const CATEGORIES_QUERY_KEY = ['finances', 'categories']

export const useCategoriesQuery = () => useQuery({
  queryKey: CATEGORIES_QUERY_KEY,
  queryFn: async ({ signal }) => {
    const res = await api.finances.categories.$get({}, { init: { signal } })
    if (!res.ok) {
      throw new ResponseError(`/api/finances/categories failed: ${res.status}`, res.status)
    }
    return res.json()
  },
})
