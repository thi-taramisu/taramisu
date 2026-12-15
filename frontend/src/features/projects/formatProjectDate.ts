export function formatProjectDate(value: string, now: Date, language: string) {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const day = date.toDateString()
  const today = day === now.toDateString()
  if (today || day === yesterday.toDateString()) {
    return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(today ? 0 : -1, 'day')
  }
  return date.toLocaleDateString(language, { month: 'short', day: 'numeric' })
}
