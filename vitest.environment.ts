import type { Environment } from 'vitest/runtime'
import { builtinEnvironments } from 'vitest/runtime'

const happyDom = builtinEnvironments['happy-dom']

// Vitest's happy-dom environment replaces these with happy-dom's own. happy-dom's fetch prints every non-2xx response
// and every failed or aborted request to the console, so the requests the tests answer with errors flood the output.
// Putting Node's back keeps the DOM from happy-dom while requests go through Node's fetch. The classes below also get
// Node's implementations, since Node's fetch rejects a Request or an AbortSignal made by happy-dom and sends a FormData
// made by happy-dom as the text "[object Object]". Node's FormData takes no form element, so `new FormData(form)`
// throws in the tests
const nodeFetchGlobalNames = ['fetch', 'Request', 'Response', 'Headers', 'AbortController', 'AbortSignal', 'FormData']

export default {
  ...happyDom,
  name: 'happy-dom-with-node-fetch',
  async setup(global, options) {
    const nodeFetchGlobals = nodeFetchGlobalNames.map(globalName => [globalName, global[globalName]])
    const happyDomEnvironment = await happyDom.setup(global, options)
    for (const [globalName, value] of nodeFetchGlobals) {
      Object.defineProperty(global, globalName, { value, configurable: true, writable: true })
    }
    return happyDomEnvironment
  },
} satisfies Environment
