import { Box, FileWarning, Folder, Route, ShieldAlert, type LucideIcon } from 'lucide-react'
import type { EntityType } from '../../api/models/tree'

/** Icon of each element type in the tree and on the drag card. */
export const ENTITY_ICONS = {
  items: Folder,
  assets: Box,
  'damage-scenarios': FileWarning,
  'threat-scenarios': ShieldAlert,
  'attack-paths': Route,
} satisfies Record<EntityType, LucideIcon>
