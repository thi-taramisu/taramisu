import { Box, FileWarning, Folder, FolderOpen, Route, ShieldAlert, type LucideIcon } from 'lucide-react'
import type { EntityType } from '@/api/models/tree'

/** The same type icons are used in navigation, search and the relationship graph. */
export const ENTITY_ICONS = {
  projects: FolderOpen,
  items: Folder,
  assets: Box,
  'damage-scenarios': FileWarning,
  'threat-scenarios': ShieldAlert,
  'attack-paths': Route,
} satisfies Record<'projects' | EntityType, LucideIcon>
