import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { forgetBrowserSession, LOGIN_KEY } from '../auth/sharedLogin'
import { i18n } from '../i18n'

beforeEach(() => i18n.changeLanguage('en'))
afterEach(cleanup)
// The login is shared through localStorage and a browser-session cookie, which outlive a test like a tab.
afterEach(() => {
  localStorage.removeItem(LOGIN_KEY)
  forgetBrowserSession()
})

// React Flow needs these browser APIs, which jsdom does not provide.
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverMock

class DOMMatrixReadOnlyMock {
  m22 = 1
  constructor(transform?: string) {
    const scale = transform?.match(/scale\(([\d.]+)\)/)?.[1]
    if (scale) this.m22 = Number(scale)
  }
}
globalThis.DOMMatrixReadOnly = DOMMatrixReadOnlyMock as unknown as typeof DOMMatrixReadOnly

// Object URLs for file previews, which jsdom does not implement. Tests spy on these for return values.
URL.createObjectURL = () => ''
URL.revokeObjectURL = () => {}
