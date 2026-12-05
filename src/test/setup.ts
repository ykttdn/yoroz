import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, onTestFinished } from 'vitest'

export const server = setupServer()

// Returns the requests the app sends from now until the current test finishes, in the order sent, for a test whose
// requests leave nothing in the app to check, such as one sent and then aborted
export const recordSentRequests = () => {
  const sentRequests: Request[] = []
  const recordRequest = ({ request }: { request: Request }) => {
    // Records a copy so that json() on a recorded request doesn't throw after a handler reads the body. The copy from
    // clone() alone holds the AbortController behind its signal only weakly, so once garbage collection frees that
    // controller, aborting the request no longer aborts the copy's signal. Passing the request's signal to a new
    // Request makes the copy hold its own controller
    sentRequests.push(new Request(request.clone(), { signal: request.signal }))
  }
  server.events.on('request:start', recordRequest)
  onTestFinished(() => {
    server.events.removeListener('request:start', recordRequest)
  })
  return sentRequests
}

// Reads the JSON bodies of the sent requests with the given method only, so that a request without a body, such as a
// GET, doesn't make json() throw
export const readJsonBodies = <Body>(sentRequests: Request[], method: string) =>
  Promise.all(
    sentRequests
      .filter(request => request.method === method)
      .map(request => request.json() as Promise<Body>),
  )

// The 'error' strategy fails an unhandled request instead of sending it to the real network
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))

afterEach(() => server.resetHandlers())

afterAll(() => server.close())
