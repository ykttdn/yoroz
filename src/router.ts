import { createRouter, createWebHistory } from 'vue-router'

import { getCachedOrFetchUser } from './auth'
import AuthenticatedLayoutContainer from './containers/AuthenticatedLayoutContainer.vue'
import type { User } from './types'
import FinancesView from './views/FinancesView.vue'
import HomeView from './views/HomeView.vue'
import LoginView from './views/LoginView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: AuthenticatedLayoutContainer,
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'home', component: HomeView },
        { path: 'finances', name: 'finances', component: FinancesView },
      ],
    },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  let user: User | null
  try {
    user = await getCachedOrFetchUser()
  } catch {
    // An aborted navigation would leave a blank page, so send the user to the login screen instead
    user = null
  }
  if (to.meta.requiresAuth && !user) {
    return { name: 'login' }
  }
  if (to.name === 'login' && user) {
    return { name: 'home' }
  }
})

export default router
