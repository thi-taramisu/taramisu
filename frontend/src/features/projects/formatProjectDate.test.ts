import { describe, expect, it } from 'vitest'
import { formatProjectDate } from './formatProjectDate'

describe('project dates', () => {
  const now = new Date('2026-12-02T12:05:15')

  it('shows today on the same local calendar day in the interface language', () => {
    expect(formatProjectDate('2026-12-02T10:01:00', now, 'en')).toBe('today')
    expect(formatProjectDate('2026-12-02T12:03:00', now, 'de')).toBe('heute')
  })

  it('handles local midnight and date-only records', () => {
    expect(formatProjectDate('2026-12-01T23:59:00', new Date('2026-12-02T00:01:00'), 'en')).toBe('yesterday')
    expect(formatProjectDate('2026-12-01', now, 'en')).toBe('yesterday')
    expect(formatProjectDate('2026-12-02', now, 'en')).toBe('today')
    expect(formatProjectDate('2026-11-30', now, 'en')).toBe('Nov 30')
  })
})
