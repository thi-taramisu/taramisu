import type { ReactNode } from 'react'
import { useRouteError, type RouteObject } from 'react-router-dom'

/** Passes render errors on to React and Sentry instead of the router's error page, which shows the stack trace. */
function RethrowRouteError(): never {
  throw useRouteError()
}

/** `App` keeps its own `<Routes>`; the data router around it is what lets a form block leaving it (`useBlocker`). */
export function appRoutes(app: ReactNode): RouteObject[] {
  return [{ path: '*', element: app, ErrorBoundary: RethrowRouteError }]
}
