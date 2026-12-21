/** Image types that image uploads accept; the backend stores only these (`replace-project-title-image`). */
export const IMAGE_TYPES = ['image/png', 'image/jpeg']

/**
 * Largest image an upload accepts, in bytes.
 *
 * This check only gives users an early error message. The size limit is set in three places, which must agree:
 * - here, for the message in the browser,
 * - the backend upload handler (`backend/internal/httpapi/project_title_image.go`), which enforces it,
 * - `client_max_body_size` in proxy/nginx.conf, which limits the whole request and must stay above this.
 */
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024

export type ImageError = 'type' | 'size'

/** Returns why the file can't be uploaded, or null if it can. */
export function validateImage(file: File): ImageError | null {
  // `accept` only filters the file picker, other files can still be chosen.
  if (!IMAGE_TYPES.includes(file.type)) return 'type'
  if (file.size > MAX_IMAGE_SIZE) return 'size'
  return null
}
