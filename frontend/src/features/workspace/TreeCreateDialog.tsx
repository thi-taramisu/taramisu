import type { TreeNode } from '../../api/models/tree'
import { CreateAssetDialog } from '../assets/CreateAssetDialog'
import { CreateDamageScenarioDialog } from '../damage-scenarios/CreateDamageScenarioDialog'
import { CreateThreatScenarioDialog } from '../threat-scenarios/CreateThreatScenarioDialog'
import { CreateAttackPathDialog } from '../attack-paths/CreateAttackPathDialog'

export interface TreeCreateTarget {
  parent: TreeNode
  itemId: string
  opener: HTMLElement | null
}

export function TreeCreateDialog({ projectId, target, onClose }: { projectId: string; target: TreeCreateTarget; onClose: () => void }) {
  const { parent, itemId, opener } = target
  const props = {
    projectId,
    open: true,
    onOpenChange: (open: boolean) => { if (!open) onClose() },
    returnFocusTo: opener,
    lockedItemId: itemId,
  }
  switch (parent.type) {
    case 'items': return <CreateAssetDialog {...props} />
    case 'assets': return <CreateDamageScenarioDialog {...props} initialAssetId={parent.id} />
    case 'damage-scenarios': return <CreateThreatScenarioDialog {...props} initialParent={parent} />
    case 'threat-scenarios': return <CreateAttackPathDialog {...props} initialParent={parent} />
    default: return null
  }
}
