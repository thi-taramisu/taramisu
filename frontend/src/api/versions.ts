import { ApiError } from './errors'

/** Optional for projects from the mock project API. The API uses strong, quoted ETags. */
export interface Versioned {
  version?: number
}

export function ifMatch(version: number | undefined): Record<string, string> {
  return version === undefined ? {} : { 'If-Match': `"${version}"` }
}

/**
 * `If-Match` for a write that must not happen without the version that was shown: rejects with 428 without asking the
 * backend. Never obtain a fresh version to replace the version a form was loaded with.
 */
export function requireVersion(version: number | undefined): Record<string, string> {
  if (version === undefined || !Number.isInteger(version) || version < 0) throw new ApiError(428, 'Reload the record before changing it: its original version is required.')
  return { 'If-Match': `"${version}"` }
}

export function isVersionConflict(error: unknown) {
  return error instanceof ApiError && (error.status === 412 || error.status === 428)
}
