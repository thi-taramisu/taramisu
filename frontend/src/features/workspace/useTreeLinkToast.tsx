import { Link2, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { showToast } from '@/components/toast/showToast'
import type { TreeNode } from '../../api/models/tree'
import { AssetWithoutPropertiesError, useLinkInTree, useUndoTreeLink } from '../../api/queries/items'
import { formatEntityId } from './entities'
import { isLinkable, type TreeDrag } from './treeDragDrop'

/** Display ID of an element; items have none and are named instead. */
function label(node: TreeNode) {
  return formatEntityId(node.code) ?? node.name
}

/**
 * Links a dropped element right away and reports it in a toast with an undo (#349), so a drop needs no confirmation.
 * Each drop awaits its own request, so quick drops one after another each get their toast and undo.
 */
export function useTreeLinkToast(projectId: string) {
  const { t } = useTranslation()
  const link = useLinkInTree(projectId)
  const undo = useUndoTreeLink(projectId)

  async function undoLink(step: () => Promise<void>) {
    try {
      await undo.mutateAsync(step)
      showToast({ tone: 'info', icon: Undo2, title: t('ui:treeUndone') })
    } catch {
      showToast({ tone: 'error', title: t('ui:treeUndoError') })
    }
  }

  return async (drag: TreeDrag, target: TreeNode) => {
    const { type, id } = drag.node
    if (!isLinkable(type)) return
    // Type and display ID only, e.g. "Attack Path AP-1 linked to Threat Scenario TS-1"; the names would make the toast long.
    const names = {
      elementType: t(`entities.${type}`),
      element: label(drag.node),
      targetType: t(`entities.${target.type}`),
      target: label(target),
    }
    try {
      const result = await link.mutateAsync({ type, id, itemId: drag.item.id, to: target.id })
      showToast({
        tone: 'success',
        icon: Link2,
        title: drag.parent ? t('ui:treeAdded', names) : t('ui:treeLinked', names),
        description: result.properties && t('ui:treeLinkedProperties', { properties: result.properties.join(', ') }),
        actions: [{ label: t('ui:treeUndo'), icon: Undo2, onClick: () => void undoLink(result.undo) }],
      })
    } catch (error) {
      showToast({ tone: 'error', title: error instanceof AssetWithoutPropertiesError ? t('ui:treeLinkNoProperties', names) : t('ui:treeLinkError') })
    }
  }
}
