import { ApiError } from './errors'

/** The image as a data URL: an `<img>` cannot send the token the download needs, and a data URL needs no cleanup. */
export async function readImage(blob: Blob) {
  // Only the image types the backend stores; anything else is not shown.
  const type = blob.type.split(';')[0].trim()
  if (type !== 'image/png' && type !== 'image/jpeg') throw new ApiError(415, 'The project image is not a PNG or JPEG image.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  // In chunks, because a spread of a whole image exceeds the argument limit.
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  return `data:${type};base64,${btoa(binary)}`
}
