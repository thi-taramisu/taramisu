import { Box, FileWarning, Folder, Route, ShieldAlert, type LucideIcon } from 'lucide-react'
import type { EntityType } from '../../api/models/tree'

/** Icon of each element type in the tree, on the drag card and in the "+ New" menu. */
export const ENTITY_ICONS = {
  items: Folder,
  assets: Box,
  'damage-scenarios': FileWarning,
  'threat-scenarios': ShieldAlert,
  'attack-paths': Route,
} satisfies Record<EntityType, LucideIcon>
