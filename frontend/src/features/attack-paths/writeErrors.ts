import { ApiError } from '../../api/errors'

export function isVersionConflict(error: unknown) {
  return error instanceof ApiError && (error.status === 412 || error.status === 428)
}
