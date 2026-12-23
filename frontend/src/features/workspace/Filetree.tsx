import { isFileDrag, useAttachmentDrop } from '../attachments/useAttachmentDrop'
import { useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ChevronRight, FolderKanban, GripVertical, Inbox } from 'lucide-react'
import { matchPath, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { EntityType, TreeNode } from '../../api/models/tree'
import { ENTITY_TYPES, entityTitle, nodesBelow, findNodePaths, selectedHierarchyPath, hierarchyPathKey, hierarchySearch, projectSearch, sharedNodeKeys } from './entities'
import { FiletreeLink, FiletreeRowLink } from './FiletreeLink'
import { FiletreeDeleteZone } from './FiletreeDeleteZone'
import { FiletreeDragPreview } from './FiletreeDragPreview'
import { ENTITY_ICONS } from '@/lib/entityIcons'
import { combineHandlers, DragContext, rowStates, useOpenOnDragHover, useRowDrag, type FiletreeDragProps } from './useFiletreeDrag'
import type { TreeDrag } from './treeDragDrop'
import { useTranslation } from 'react-i18next'
import { FiletreeRowMenu } from './FiletreeRowMenu'
import { DisclosureContext, useExpanded } from './filetreeDisclosure'
import { TreeCreateDialog, type TreeCreateTarget } from './TreeCreateDialog'
import { canShowElements } from '../../api/projectFeatures'

function BranchChevron({ expanded }: { expanded: boolean }) {
  return <ChevronRight aria-hidden="true" className={`size-3.5 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`} />
}

/** Link of a row, or the toggle of a row without a page ("Unassigned"); the arrow keys move between these. */
function rowTarget(row: Element | null | undefined) {
  return row?.querySelector('a') ?? row?.querySelector('button') ?? undefined
}

const childTypes = {
  items: 'assets',
  assets: 'damage-scenarios',
  'damage-scenarios': 'threat-scenarios',
  'threat-scenarios': 'attack-paths',
  'attack-paths': undefined,
} as const

interface BranchProps {
  node: TreeNode
  /** The item the node belongs to; the item itself for items. */
  item?: TreeNode
  /** The element the node is shown below; none for items and the elements in "Unassigned". */
  parent?: TreeNode
  projectId: string
  selectedPath: string
  search: string
  ancestors: readonly TreeNode[]
  shared: ReadonlySet<string>
  activeKey: string
  disclosureParent: readonly string[]
  onCreate?: (target: TreeCreateTarget) => void
  showDragHandle?: boolean
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
}

function FiletreeBranch({ node, item = node, parent, projectId, selectedPath, search, ancestors, shared, activeKey, disclosureParent, showDragHandle, onCreate, onKeyDown }: BranchProps) {
  const { t } = useTranslation()
  const itemId = node.type === 'items' ? node.id : ancestors.find((ancestor) => ancestor.type === 'items')?.id
  const path = [...ancestors, node]
  const selected = hierarchyPathKey(path) === activeKey
  const linkSearch = hierarchySearch(search, path, shared.has(`${node.type}/${node.id}`))
  const below = nodesBelow(node)
  const fileDrop = useAttachmentDrop({ type: node.type, id: node.id, name: entityTitle(node) })
  const rowDrag = useRowDrag(node, item, parent)
  const disclosurePath = [...disclosureParent, `${node.type}:${node.id}`]
  const [expanded, setExpanded] = useExpanded(below, path, disclosurePath, activeKey, selectedPath)
  const childType = childTypes[node.type]
  const { canLinkTo } = useContext(DragContext)
  const canCreate = Boolean(childType && itemId && canShowElements(projectId, childType) &&
    (node.type !== 'assets' || canLinkTo?.(node) !== false))
  const hasChildren = below.length > 0
  const hoverOpen = useOpenOnDragHover(hasChildren && !expanded, () => setExpanded(true))
  const Icon = ENTITY_ICONS[node.type]

  return (
    <Collapsible asChild open={expanded} onOpenChange={setExpanded}>
      <li>
        <FiletreeRowMenu path={disclosurePath} name={entityTitle(node)} hasChildren={hasChildren}
          newLabel={childType && t(`navigation.createChild.${childType}`)}
          onCreate={canCreate && onCreate && itemId ? (opener) => onCreate({ parent: node, itemId, opener }) : undefined}
        >
          <div
            data-file-drop={fileDrop.over ? 'active' : undefined}
            data-filetree-row
            data-drop={rowDrag.state}
            className={`flex min-w-0 items-center gap-0.5 rounded-md ${fileDrop.over ? 'bg-primary/15 ring-2 ring-primary' : rowDrag.state ? rowStates[rowDrag.state] : ''}`}
            {...rowDrag.props}
            onDragOver={(event) => isFileDrag(event) ? fileDrop.props.onDragOver(event) : rowDrag.props.onDragOver?.(event)}
            onDrop={(event) => isFileDrag(event) ? fileDrop.props.onDrop(event) : rowDrag.props.onDrop?.(event)}
            onDragEnter={(event) => isFileDrag(event) ? fileDrop.props.onDragEnter(event) : combineHandlers(rowDrag.props.onDragEnter, hoverOpen.onDragEnter)?.(event)}
            onDragLeave={(event) => isFileDrag(event) ? fileDrop.props.onDragLeave(event) : combineHandlers(rowDrag.props.onDragLeave, hoverOpen.onDragLeave)?.(event)}
          >
            {hasChildren ? (
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-6 rounded-md"
                  aria-label={t(expanded ? 'navigation.collapseElement' : 'navigation.expandElement', { name: entityTitle(node) })}
                  onKeyDown={onKeyDown}
                >
                  <BranchChevron expanded={expanded} />
                </Button>
              </CollapsibleTrigger>
            ) : <span aria-hidden="true" className="w-6 shrink-0" />}
            <FiletreeLink contextName={ancestors.length ? ancestors.map(entityTitle).join(' / ') : undefined} itemId={itemId} node={node} projectId={projectId} search={linkSearch} selected={selected} icon={Icon} onKeyDown={onKeyDown} draggable={rowDrag.props.draggable && false} />
            {showDragHandle && rowDrag.props.draggable && (
              <span aria-hidden="true" title={t('navigation.dragElement', { name: entityTitle(node) })} className="flex size-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing">
                <GripVertical className="size-3.5" />
              </span>
            )}
          </div>
        </FiletreeRowMenu>
        {hasChildren && (
          <CollapsibleContent asChild forceMount hidden={!expanded}>
            <ul className="mt-[3px] ml-3 space-y-[3px] border-l border-sidebar-border pl-1">
              {node.children?.map((child) => (
                <FiletreeBranch key={`${child.type}/${child.id}`} node={child} item={item} parent={node} ancestors={path} disclosureParent={disclosurePath} onCreate={onCreate} shared={shared} activeKey={activeKey} projectId={projectId} selectedPath={selectedPath} search={search} onKeyDown={onKeyDown} />
              ))}
              {/* Only while something is unassigned; otherwise the section would be an empty row below every item. */}
              {node.unassigned?.length ? (
                <FiletreeUnassigned ancestors={path} disclosureParent={disclosurePath} onCreate={onCreate} shared={shared} activeKey={activeKey} item={item} nodes={node.unassigned} projectId={projectId} selectedPath={selectedPath} search={search} onKeyDown={onKeyDown} />
              ) : null}
            </ul>
          </CollapsibleContent>
        )}
      </li>
    </Collapsible>
  )
}

interface UnassignedProps extends Omit<BranchProps, 'node' | 'parent'> {
  item: TreeNode
  nodes: TreeNode[]
}

/** "Unassigned" section of an item (Flexible Definition wireframe): its elements without links, grouped by type. */
function FiletreeUnassigned({ item, nodes, projectId, selectedPath, search, ancestors, disclosureParent, shared, activeKey, onCreate, onKeyDown }: UnassignedProps) {
  const { t } = useTranslation()
  const id = useId()
  const disclosurePath = [...disclosureParent, 'unassigned']
  const [expanded, setExpanded] = useExpanded(nodes, ancestors, disclosurePath, activeKey, selectedPath)
  const hoverOpen = useOpenOnDragHover(!expanded, () => setExpanded(true))
  const groups = (Object.keys(ENTITY_TYPES) as EntityType[])
    .map((type) => ({ type, nodes: nodes.filter((node) => node.type === type) }))
    .filter((group) => group.nodes.length > 0)

  return (
    <Collapsible asChild open={expanded} onOpenChange={setExpanded}>
      <li>
        <FiletreeRowMenu path={disclosurePath} name={t('navigation.unassigned')} hasChildren>
          <div data-filetree-row className="flex min-w-0 items-center rounded-md" {...hoverOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                onKeyDown={onKeyDown}
                className="flex min-w-0 flex-1 items-center gap-0.5 rounded-md border border-dashed border-input text-[13px] leading-[18px] text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <span className="flex size-6 shrink-0 items-center justify-center">
                  <BranchChevron expanded={expanded} />
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1">
                  <Inbox aria-hidden="true" className="size-3.5 shrink-0" />
                  {/* Read as "Unassigned in Headlamp system, 3 elements", so the sections of several items stay apart. The spaces
                      sit outside the spans so the accessible name keeps them; flex layout does not render them. */}
                  <span className="truncate">{t('navigation.unassigned')}</span>{' '}
                  <span className="sr-only">{t('navigation.unassignedIn', { name: entityTitle(item) })}</span>{' '}
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-xs tabular-nums">
                    {nodes.length}
                  </span>{' '}
                  <span className="sr-only">{t('navigation.unassignedElements', { count: nodes.length })}</span>
                </span>
              </button>
            </CollapsibleTrigger>
          </div>
        </FiletreeRowMenu>
        <CollapsibleContent asChild forceMount hidden={!expanded}>
          <ul className="mt-[3px] ml-3 space-y-[3px] border-l border-sidebar-border pl-1">
            {groups.map((group) => (
              <li key={group.type}>
                {/* Named "Damage Scenarios in Headlamp system", so the lists of several items stay apart. */}
                <div id={`${id}-${group.type}`} className="px-1.5 pt-1 pb-0.5 text-[11px] font-medium uppercase text-muted-foreground">
                  {t(`entityGroups.${group.type}`)}{' '}<span className="sr-only">{t('navigation.inItem', { name: entityTitle(item) })}</span>
                </div>
                <ul aria-labelledby={`${id}-${group.type}`} className="space-y-[3px]">
                  {group.nodes.map((node) => (
                    <FiletreeBranch key={`${node.type}/${node.id}`} node={node} item={item} ancestors={ancestors} disclosureParent={disclosurePath} onCreate={onCreate} shared={shared} activeKey={activeKey} projectId={projectId} selectedPath={selectedPath} search={search} onKeyDown={onKeyDown} showDragHandle />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </li>
    </Collapsible>
  )
}

interface ProjectProps extends Pick<BranchProps, 'projectId' | 'selectedPath' | 'search' | 'activeKey' | 'onKeyDown'> {
  name: string
  items: readonly TreeNode[]
  /** Rows of the items. */
  children: ReactNode
}

/** The project at the top of the tree; it starts open and has a page but is no element, so it cannot be dragged or linked. */
function FiletreeProject({ name, items, projectId, selectedPath, search, activeKey, onKeyDown, children }: ProjectProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useExpanded(items, [], [], activeKey, selectedPath, true)
  const selected = !matchPath('/projects/:projectId/:type/:entityId/*', selectedPath)

  return (
    <Collapsible asChild open={expanded} onOpenChange={setExpanded}>
      <li>
        <FiletreeRowMenu path={[]} name={name} hasChildren={items.length > 0}>
          <div data-filetree-row className="flex min-w-0 items-center gap-0.5 rounded-md">
            {items.length > 0 ? (
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-6 rounded-md"
                  aria-label={t(expanded ? 'navigation.collapseElement' : 'navigation.expandElement', { name })}
                  onKeyDown={onKeyDown}
                >
                  <BranchChevron expanded={expanded} />
                </Button>
              </CollapsibleTrigger>
            ) : <span aria-hidden="true" className="w-6 shrink-0" />}
            <FiletreeRowLink
              to={{ pathname: `/projects/${projectId}`, search: projectSearch(search) }}
              title={`${t('navigation.project')}: ${name}`}
              name={name}
              selected={selected}
              icon={FolderKanban}
              onKeyDown={onKeyDown}
            />
          </div>
        </FiletreeRowMenu>
        {items.length > 0 && (
          <CollapsibleContent asChild forceMount hidden={!expanded}>
            <ul className="mt-[3px] ml-3 space-y-[3px] border-l border-sidebar-border pl-1">{children}</ul>
          </CollapsibleContent>
        )}
      </li>
    </Collapsible>
  )
}

/** Disclosure navigation: native Tab/Enter/Space, with optional arrow-key navigation. */
export function Filetree({ nodes, projectId, projectName, canCreate = false, onLink, onDelete, canLinkTo }: {
  nodes: readonly TreeNode[]
  projectId: string
  projectName: string
  canCreate?: boolean
} & FiletreeDragProps) {
  const { t } = useTranslation()
  const [createTarget, setCreateTarget] = useState<TreeCreateTarget>()
  const [command, setCommand] = useState<{ path: readonly string[]; open: boolean }>()
  const [drag, setDrag] = useState<TreeDrag>()
  const [preview, setPreview] = useState<TreeDrag>()
  const previewCard = useRef<HTMLDivElement>(null)
  // The card has to exist before the drag start returns, so it is rendered synchronously.
  const renderPreview = (next: TreeDrag) => {
    flushSync(() => setPreview(next))
    return previewCard.current
  }
  const { pathname, search } = useLocation()
  const selectedPath = matchPath('/projects/:projectId/:type/:entityId/*', pathname)?.pathnameBase ?? pathname
  const match = matchPath('/projects/:projectId/:type/:entityId/*', pathname)
  const shared = useMemo(() => sharedNodeKeys(nodes), [nodes])
  const paths = match ? findNodePaths(match.params.type as EntityType, match.params.entityId ?? '', nodes) : []
  const active = selectedHierarchyPath(paths, search)
  const activeKey = active ? hierarchyPathKey(active) : ''
  const root = useRef<HTMLUListElement>(null)

  useEffect(() => {
    if (activeKey) root.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeKey])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const row = event.currentTarget.closest('[data-filetree-row]')
    const item = row?.parentElement
    const current = rowTarget(row)
    if (!item || !current || !root.current) return

    const targets = Array.from(root.current.querySelectorAll('[data-filetree-row]'))
      .filter((entry) => !entry.closest('[hidden]'))
      .map(rowTarget)
    const index = targets.indexOf(current)
    const toggle = row?.querySelector('button')
    let target: HTMLElement | undefined

    switch (event.key) {
      case 'ArrowDown': target = targets[index + 1]; break
      case 'ArrowUp': target = targets[index - 1]; break
      case 'Home': target = targets[0]; break
      case 'End': target = targets.at(-1); break
      case 'ArrowRight':
        if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
        else target = rowTarget(item.querySelector(':scope > ul [data-filetree-row]'))
        break
      case 'ArrowLeft':
        if (toggle?.getAttribute('aria-expanded') === 'true') {
          toggle.click()
          target = current
        } else {
          // The type groups of "Unassigned" are list entries without a row, so they are skipped.
          let parent = item.parentElement?.closest('li')
          while (parent && !parent.querySelector(':scope > [data-filetree-row]')) parent = parent.parentElement?.closest('li')
          target = rowTarget(parent?.querySelector(':scope > [data-filetree-row]'))
        }
        break
      default: return
    }
    event.preventDefault()
    target?.focus()
  }

  return (
    <DisclosureContext.Provider value={{ command, setBranch: (path, open) => setCommand({ path, open }) }}>
      <DragContext.Provider value={{ drag, setDrag, onLink, onDelete, canLinkTo, renderPreview, clearPreview: () => setPreview(undefined) }}>
        <FiletreeRowMenu path={[]} name={t('navigation.projectElements')} hasChildren={nodes.length > 0}>
          <div className="-mx-3 min-w-0 flex-1 px-3">
            <ul ref={root} className="space-y-[3px]">
              <FiletreeProject name={projectName} items={nodes} activeKey={activeKey} projectId={projectId} selectedPath={selectedPath} search={search} onKeyDown={handleKeyDown}>
                {nodes.map((node) => (
                  <FiletreeBranch key={`${node.type}/${node.id}`} node={node} ancestors={[]} disclosureParent={[]} onCreate={canCreate ? setCreateTarget : undefined} shared={shared} activeKey={activeKey} projectId={projectId} selectedPath={selectedPath} search={search} onKeyDown={handleKeyDown} />
                ))}
              </FiletreeProject>
            </ul>
            {nodes.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t('ui:noElements')}</p>}
          </div>
        </FiletreeRowMenu>
        <FiletreeDeleteZone />
        <FiletreeDragPreview drag={preview} ref={previewCard} />
        {canCreate && createTarget && (
          <TreeCreateDialog projectId={projectId} target={createTarget} onClose={() => setCreateTarget(undefined)} />
        )}
      </DragContext.Provider>
    </DisclosureContext.Provider>
  )
}
