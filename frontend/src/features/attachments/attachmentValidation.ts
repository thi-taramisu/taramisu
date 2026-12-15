const MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain'])
const EXTENSIONS = /\.(pdf|png|jpe?g|gif|webp|txt)$/i

/** Same limits as the planned backend adapter (#500); the backend must still validate file contents. */
export function fileError(file: File): string | undefined {
  if (file.size > 10 * 1024 * 1024) return 'ui:fileDrop.tooLarge'
  if (!MIME_TYPES.has(file.type) && (file.type !== '' || !EXTENSIONS.test(file.name))) return 'ui:fileDrop.invalidType'
}

