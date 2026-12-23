import { useContext, useRef, type ReactElement } from 'react'
import { ChevronDown, ChevronUp, Plus } from 'lucide-react'
import { ContextMenu } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { DisclosureContext } from './filetreeDisclosure'

interface Props {
  children: ReactElement
  path: readonly string[]
  name: string
  hasChildren: boolean
  newLabel?: string
  onCreate?: (opener: HTMLElement | null) => void
}

const itemStyle = 'flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground'

export function FiletreeRowMenu({ children, path, name, hasChildren, newLabel, onCreate }: Props) {
  const { t } = useTranslation()
  const { setBranch } = useContext(DisclosureContext)
  const row = useRef<HTMLDivElement>(null)
  const openingDialog = useRef(false)
  const focusedBefore = useRef<Element | null>(null)
  const target = () => row.current?.querySelector<HTMLElement>('a, button') ?? null

  if (!hasChildren && !onCreate) return children

  return (
    <ContextMenu.Root modal={false} onOpenChange={(open) => {
      if (!open) return
      openingDialog.current = false
      focusedBefore.current = row.current?.contains(document.activeElement) ? document.activeElement : null
    }}>
      <ContextMenu.Trigger asChild ref={row} onKeyDown={(event) => {
        if (event.defaultPrevented || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return
        event.preventDefault()
        const rect = event.target instanceof HTMLElement ? event.target.getBoundingClientRect() : event.currentTarget.getBoundingClientRect()
        event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left, clientY: rect.bottom }))
      }}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content aria-label={name} className="z-50 min-w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (openingDialog.current || document.activeElement !== document.body) return
            // The menu of the whole tree also opens from rows without their own; focus goes back there unless it got hidden.
            const focusTarget = [focusedBefore.current, target()].find((element) => element?.isConnected && !element.closest('[hidden]'))
            if (focusTarget instanceof HTMLElement) focusTarget.focus()
          }}
        >
          {onCreate && (
            <ContextMenu.Item className={itemStyle} onSelect={() => { openingDialog.current = true; onCreate(target()) }}>
              <Plus className="size-4" aria-hidden="true" />{newLabel}
            </ContextMenu.Item>
          )}
          {hasChildren && (
            <>
              <ContextMenu.Item className={itemStyle} onSelect={() => setBranch(path, true)}>
                <ChevronDown className="size-4" aria-hidden="true" />{t(path.length ? 'navigation.expandBranch' : 'navigation.expandAll')}
              </ContextMenu.Item>
              <ContextMenu.Item className={itemStyle} onSelect={() => setBranch(path, false)}>
                <ChevronUp className="size-4" aria-hidden="true" />{t(path.length ? 'navigation.collapseBranch' : 'navigation.collapseAll')}
              </ContextMenu.Item>
            </>
          )}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}
