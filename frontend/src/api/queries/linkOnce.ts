import { ApiError } from '../errors'

/**
 * Links an element and takes a link that exists already as done. A link can be saved although the call failed, as it
 * reads the relations afterwards; trying again is then rejected with 409. Archived projects reject with 409 too, so the
 * stored relations decide.
 */
export async function linkOnce<Relations>(
  link: () => Promise<Relations>,
  readRelations: () => Promise<Relations>,
  isLinked: (relations: Relations) => boolean,
): Promise<Relations> {
  try {
    return await link()
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error
    const stored = await readRelations()
    if (!isLinked(stored)) throw error
    return stored
  }
}
