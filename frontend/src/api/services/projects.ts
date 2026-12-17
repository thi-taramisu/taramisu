import type { NewProject, Project, ProjectUpdate } from '../models/project'

// Service of the project list and the project settings. `../projects.ts` implements it on the openapi-fetch
// client, `../mocks/mockProjectApi.ts` in memory (tests and the example project).

/**
 * Projects of the current user. `list`, `get`, `create`, `update` and `delete` follow `/api/v1/projects`;
 * `archive` and `restore` use the project lifecycle endpoints, `setFavorite` the favorite endpoints, `image`, `setImage`
 * and `removeImage` the title image endpoint. Calls reject
 * with an `ApiError`, e.g. 404 for unknown projects, 403 for missing rights and 422 for invalid bodies.
 */
export interface ProjectService {
  list(): Promise<Project[]>
  get(projectId: string): Promise<Project>
  create(body: NewProject): Promise<Project>
  /** Owners only: changes the name and the description. */
  update(projectId: string, body: ProjectUpdate, version?: number): Promise<Project>
  setFavorite(projectId: string, favorite: boolean): Promise<void>
  /** Owners only: makes the project read-only for all members. */
  archive(projectId: string): Promise<Project>
  /** Owners only. */
  restore(projectId: string): Promise<Project>
  /** Owners only. */
  delete(projectId: string, version?: number): Promise<void>
  /** The title image as a data URL; only for a project with `hasImage`. */
  image(projectId: string): Promise<string>
  /** Owners only: uploads or replaces the title image (PNG or JPEG). Raises the project's version. */
  setImage(projectId: string, file: File): Promise<void>
  /** Owners only: removes the title image. Raises the project's version if there was one. */
  removeImage(projectId: string): Promise<void>
}
