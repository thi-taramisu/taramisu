import { createContext, useContext, useState } from 'react'
import type { TreeNode } from '../../api/models/tree'
import { hierarchyPathKey } from './entities'

interface DisclosureCommand {
  path: readonly string[]
  open: boolean
}

export const DisclosureContext = createContext<{
  command?: DisclosureCommand
  setBranch: (path: readonly string[], open: boolean) => void
}>({ setBranch: () => {} })

function isOnActivePath(path: readonly TreeNode[], activeKey: string): boolean {
  const key = hierarchyPathKey(path)
  return activeKey === key || activeKey.startsWith(`${key.slice(0, -1)},`)
}

/** Manual choices survive tab switches. Selecting a different element reveals its own hierarchy path. */
export function useExpanded(below: readonly TreeNode[], ancestors: readonly TreeNode[], path: readonly string[], activeKey: string, selectedPath: string, startOpen = false) {
  const { command } = useContext(DisclosureContext)
  const selection = `${selectedPath}:${activeKey}`
  const onPath = () => below.some((node) => isOnActivePath([...ancestors, node], activeKey))
  // A branch added after the last command starts from its own path, so an old "Collapse all" cannot hide a new element.
  const [branch, setBranch] = useState(() => ({ selection, command, open: startOpen || onPath() }))
  const applies = command && command !== branch.command && command.path.every((part, index) => part === path[index])
  const open = applies ? command.open : branch.open || (branch.selection !== selection && onPath())
  if (branch.selection !== selection || branch.command !== command) setBranch({ selection, command, open })
  return [open, (next: boolean) => setBranch({ selection, command, open: next })] as const
}
