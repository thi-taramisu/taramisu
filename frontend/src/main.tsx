import * as Sentry from '@sentry/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import './index.css'
import { i18n } from './i18n'
import App from './App.tsx'
import { appRoutes } from './appRoutes'
import { sentryEnabled } from './sentry.ts'
import { AuthProvider } from './auth/AuthContext'

const router = createBrowserRouter(appRoutes(<App />))

createRoot(document.getElementById('root')!, sentryEnabled ? {
  onUncaughtError: Sentry.reactErrorHandler(),
  onCaughtError: Sentry.reactErrorHandler(),
  onRecoverableError: Sentry.reactErrorHandler(),
} : undefined).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </I18nextProvider>
  </StrictMode>,
)
