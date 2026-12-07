export function formatProjectDate(value: string, now: Date, language: string) {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  if (date.toDateString() === now.toDateString()) return relative.format(0, 'day')
  if (date.toDateString() === yesterday.toDateString()) return relative.format(-1, 'day')
  return date.toLocaleDateString(language, { month: 'short', day: 'numeric' })
}
