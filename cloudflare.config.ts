import { bindings, defineConfig } from 'cf/config'

import packageJson from './package.json' with { type: 'json' }

export default defineConfig({
  worker: {
    name: 'yoroz',
    // Must not be later than the newest date the bundled workerd supports, or it fails to start
    compatibilityDate: '2026-09-10',
    entrypoint: './worker/index.ts',
    assets: {
      notFoundHandling: 'single-page-application',
      // /auth/* must reach the Worker, or the SPA fallback would answer the OAuth routes with index.html
      runWorkerFirst: ['/api/*', '/auth/*'],
    },
    env: {
      DB: bindings.d1({ id: packageJson.config.d1DatabaseId }),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      AUTH_SECRET: bindings.secret(),
      ALLOWED_EMAILS: bindings.secret(),
    },
  },
})
