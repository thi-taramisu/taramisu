import { Link2, MoveRight, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { showToast } from '@/components/toast/showToast'
import type { TreeNode } from '../../api/models/tree'
import { AssetWithoutPropertiesError, useLinkInTree, useUndoTreeLink, useUnlinkInTree } from '../../api/queries/items'
import { formatEntityId } from './entities'
import { isLinkable, linkedParentIds, moveSource, type TreeDrag } from './treeDragDrop'

/** Display ID of an element; items have none and are named instead. */
function label(node: TreeNode) {
  return formatEntityId(node.code) ?? node.name
}

/**
 * Links a dropped element right away and reports it in a toast with an undo (#349), so a drop needs no confirmation.
 * An element that already has a parent keeps that link; the toast offers to move it here instead, i.e. to remove that link,
 * unless it has several and the dragged position does not tell which one is meant (`moveSource`).
 * Each drop awaits its own request, so quick drops one after another each get their toast and undo.
 */
export function useTreeLinkToast(projectId: string) {
  const { t } = useTranslation()
  const link = useLinkInTree(projectId)
  const unlink = useUnlinkInTree(projectId)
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
    let result
    try {
      result = await link.mutateAsync({ type, id, itemId: drag.item.id, to: target.id })
    } catch (error) {
      showToast({ tone: 'error', title: error instanceof AssetWithoutPropertiesError ? t('ui:treeLinkNoProperties', names) : t('ui:treeLinkError') })
      return
    }
    const { properties, undo: unlinkTarget } = result
    const description = properties && t('ui:treeLinkedProperties', { properties: properties.join(', ') })
    const undoAction = { label: t('ui:treeUndo'), icon: Undo2, onClick: () => void undoLink(unlinkTarget) }
    const source = moveSource(drag)
    if (!source) {
      const title = t(linkedParentIds(drag.item, drag.node).size > 0 ? 'ui:treeAdded' : 'ui:treeLinked', names)
      showToast({ tone: 'success', icon: Link2, title, description, actions: [undoAction] })
      return
    }

    const moveInstead = async (from: TreeNode) => {
      const moved = { ...names, sourceType: t(`entities.${from.type}`), source: label(from) }
      try {
        const { undo: relinkSource } = await unlink.mutateAsync({ type, id, from: from.id })
        // Restores the old link before removing the new one, so a failure in between leaves both links rather than none.
        const undoMove = async () => {
          await relinkSource()
          await unlinkTarget()
        }
        showToast({
          tone: 'success',
          icon: MoveRight,
          title: t('ui:treeMoved', moved),
          description,
          actions: [{ label: t('ui:treeUndo'), icon: Undo2, onClick: () => void undoLink(undoMove) }],
        })
      } catch {
        showToast({ tone: 'error', title: t('ui:treeMoveError', moved) })
      }
    }

    showToast({
      tone: 'success',
      icon: Link2,
      title: t('ui:treeAdded', names),
      description,
      actions: [{ label: t('ui:treeMove'), icon: MoveRight, onClick: () => void moveInstead(source) }, undoAction],
    })
  }
}
