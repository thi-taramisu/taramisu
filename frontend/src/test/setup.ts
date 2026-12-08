import '@testing-library/jest-dom/vitest'
import { toast } from 'sonner'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { i18n } from '../i18n'

beforeEach(() => i18n.changeLanguage('en'))
afterEach(() => {
  cleanup()
  toast.dismiss()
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

// Sonner captures the pointer for swipe-to-dismiss; jsdom does not implement it.
Element.prototype.setPointerCapture = () => {}
