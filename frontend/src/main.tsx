import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as Sentry from '@sentry/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import './index.css'
import { i18n } from './i18n'
import App from './App.tsx'
import { sentryEnabled } from './sentry.ts'
import { ApiProvider } from './api/ApiProvider'
import { retryTransient } from './api/errors'
import { AuthProvider } from './auth/AuthContext'
import { AssistantProvider } from './features/assistant/AssistantProvider'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: retryTransient } } })

createRoot(document.getElementById('root')!, sentryEnabled ? {
  onUncaughtError: Sentry.reactErrorHandler(),
  onCaughtError: Sentry.reactErrorHandler(),
  onRecoverableError: Sentry.reactErrorHandler(),
} : undefined).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <ApiProvider>
              <AssistantProvider>
                <App />
              </AssistantProvider>
            </ApiProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </I18nextProvider>
  </StrictMode>,
)
