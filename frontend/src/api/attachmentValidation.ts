const supported = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain'])

export function validateAttachment(file: File): 'tooLarge' | 'invalidType' | undefined {
  if (file.size > 10 * 1024 * 1024) return 'tooLarge'
  if (!supported.has(file.type) && (file.type !== '' || !/\.(pdf|png|jpe?g|gif|webp|txt)$/i.test(file.name))) return 'invalidType'
  return undefined
}
