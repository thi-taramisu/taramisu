import type { components } from '../schema'
import type { Versioned } from '../versions'

export type ProjectSummary = components['schemas']['ProjectSummary']

/**
 * A project as the views use it. `id`, `name`, `description` and `role` come from `TaraProjectBody` of
 * `/api/v1/projects`, `updatedAt` from `updated_at` (falling back to `created_at`), `archived` from `archived_at` and `favorite` from `is_favorite`.
 * `owner` and `image` are stored by `../mocks/mockProjectExtras.ts`.
 */
export type Project = Versioned & {
  id: string
  name: string
  description: string
  /** Role of the current user in this project. */
  role: ProjectRole
  /** Local object URL of the selected project image. */
  image?: string
  favorite: boolean
  archived: boolean
  owner?: string
  updatedAt: string
  summary?: ProjectSummary
}

/** Body of a new project; `name` and `description` match `CreateTaraProjectInputBody`. */
export interface NewProject {
  name: string
  description?: string
  /** Frontend-only until project images can be uploaded. */
  image?: File
}

/** Body of a rename; matches `UpdateTaraProjectInputBody`. */
export interface ProjectUpdate {
  name: string
  description: string
}

export type ProjectRole = 'OWNER' | 'EDITOR' | 'REVIEWER' | 'VIEWER'
