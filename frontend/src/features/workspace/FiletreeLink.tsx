import { useTranslation } from 'react-i18next'
import { useEffect, useRef, type ComponentType, type KeyboardEventHandler } from 'react'
import { Link, type To } from 'react-router-dom'
import type { TreeNode } from '../../api/models/tree'
import { entityPath, entityTitle, formatEntityId } from './entities'

interface RowLinkProps {
  to: To
  title: string
  context?: string
  name: string
  /** Display ID, shown small before the name. */
  code?: string
  selected: boolean
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  onKeyDown: KeyboardEventHandler<HTMLAnchorElement>
  /** False in a draggable row: Safari drags a link with its own preview of the address and ignores the drag card. */
  draggable?: false
}

interface FiletreeLinkProps extends Pick<RowLinkProps, 'selected' | 'icon' | 'onKeyDown' | 'draggable'> {
  itemId?: string
  contextName?: string
  node: TreeNode
  projectId: string
  search: string
}

/** Link of an element in the tree. */
export function FiletreeLink({ node, projectId, search, itemId, contextName, ...link }: FiletreeLinkProps) {
  const { t } = useTranslation()
  const params = new URLSearchParams(search)
  if (node.type === 'damage-scenarios' && itemId) params.set('itemId', itemId)
  else params.delete('itemId')
  return (
    <FiletreeRowLink
      context={contextName}
      to={{ pathname: entityPath(projectId, node.type, node.id), search: params.toString() }}
      title={`${t(`entities.${node.type}`)}: ${entityTitle(node)}`}
      name={node.name}
      code={formatEntityId(node.code)}
      {...link}
    />
  )
}

/** Link of any tree row; a label that does not fit scrolls on hover and focus. */
export function FiletreeRowLink({ to, title, context, name, code, selected, icon: Icon, onKeyDown, draggable }: RowLinkProps) {
  const label = useRef<HTMLSpanElement>(null)
  const animation = useRef<Animation | null>(null)
  const interaction = useRef({ hovered: false, focused: false })

  function stopScrolling() {
    animation.current?.cancel()
    animation.current = null
  }

  function startScrolling() {
    if (animation.current) return
    const text = label.current
    const viewport = text?.parentElement
    if (!text || !viewport || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

    const distance = text.scrollWidth - viewport.clientWidth
    if (distance <= 0) return

    const duration = Math.max(2000, distance / 35 * 1000) + 1200
    const pause = 600 / duration
    animation.current = text.animate([
      { transform: 'translateX(0)', offset: 0 },
      { transform: 'translateX(0)', offset: pause },
      { transform: `translateX(-${distance}px)`, offset: 1 - pause },
      { transform: `translateX(-${distance}px)`, offset: 1 },
    ], { duration, iterations: Infinity, direction: 'alternate', easing: 'linear' })
  }

  function updateScrolling(source: 'hovered' | 'focused', active: boolean) {
    interaction.current[source] = active
    if (interaction.current.hovered || interaction.current.focused) startScrolling()
    else stopScrolling()
  }

  useEffect(() => () => animation.current?.cancel(), [])

  return (
    <Link
      to={to}
      aria-current={selected ? 'page' : undefined}
      title={context ? `${title} · ${context}` : title}
      aria-description={context}
      draggable={draggable}
      onKeyDown={onKeyDown}
      onMouseEnter={() => updateScrolling('hovered', true)}
      onMouseLeave={() => updateScrolling('hovered', false)}
      onFocus={() => updateScrolling('focused', true)}
      onBlur={() => updateScrolling('focused', false)}
      className={`group/filetree-link flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-[5px] text-[13px] leading-[18px] outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring ${selected ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground' : ''}`}
    >
      <Icon aria-hidden={true} className="size-3.5 shrink-0 text-muted-foreground" />
      {code && <><span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{code}</span>{' '}</>}
      <span className="min-w-0 truncate motion-safe:group-hover/filetree-link:text-clip motion-safe:group-focus/filetree-link:text-clip">
        <span ref={label} className="motion-safe:group-hover/filetree-link:inline-block motion-safe:group-focus/filetree-link:inline-block">
          {name}
        </span>
      </span>
    </Link>
  )
}
