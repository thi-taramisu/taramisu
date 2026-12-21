import { afterEach, beforeEach, vi } from 'vitest'

/** Run workspace tests that exercise the desktop sidebar at its docked breakpoint. */
export function setupDockedWorkspace() {
  beforeEach(() => {
    const matchMedia = window.matchMedia?.bind(window)
    vi.stubGlobal('matchMedia', (query: string) => {
      if (query === '(min-width: 80rem)') {
        return { matches: true, addEventListener() {}, removeEventListener() {} }
      }
      return matchMedia?.(query) ?? { matches: false }
    })
  })
  afterEach(() => vi.unstubAllGlobals())
}
