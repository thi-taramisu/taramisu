import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { AlertTriangle, Box, GitBranch, Layers, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { GraphElement } from './graphModel'

import { riskClasses, riskText } from './riskStyles'
import { formatEntityId } from '../workspace/entities'

export type RelationNode = Node<{
  element: GraphElement
  href: string
  graphHref: string
  minimal: boolean
  active: boolean
  inspect: (key: string) => void
}, 'relation'>
const ICONS = { items: Layers, assets: Box, 'damage-scenarios': AlertTriangle, 'threat-scenarios': Zap, 'attack-paths': GitBranch }

export function GraphNode({ data }: NodeProps<RelationNode>) {
  const { t } = useTranslation()
  const { element, href, graphHref, minimal, active, inspect } = data
  const navigate = useNavigate()
  const inspectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(inspectTimer.current), [])
  const pointer = useRef({ x: 0, y: 0, moved: false })
  const Icon = ICONS[element.type]
  return (
    <div>
      {[Position.Left, Position.Right, Position.Top, Position.Bottom].map((position) => (
        <Handle key={position} id={position} position={position} type="source" className="opacity-0" isConnectable={false} />
      ))}
      <div
        onPointerDownCapture={(event) => { clearTimeout(inspectTimer.current); pointer.current = { x: event.clientX, y: event.clientY, moved: false } }}
        onPointerMoveCapture={(event) => {
          if (event.buttons && Math.hypot(event.clientX - pointer.current.x, event.clientY - pointer.current.y) > 4) pointer.current.moved = true
        }}
        onPointerCancelCapture={() => { pointer.current.moved = true }}
        className={cn(
          'relative nopan cursor-grab active:cursor-grabbing touch-none flex min-h-20 w-56 items-center gap-3 rounded-[2rem] border-2 px-4 py-3 text-left shadow-sm',
          riskClasses[element.risk ?? 0] ?? 'border-rating-unknown-border bg-rating-unknown text-rating-unknown-foreground',
          active && 'ring-2 ring-foreground/50 ring-offset-4 ring-offset-background',
        )}
      >
        <button
          type="button"
          className="absolute inset-0 rounded-[2rem] cursor-grab active:cursor-grabbing outline-none focus-visible:ring-4 focus-visible:ring-ring/60"
          aria-label={`${t(`entities.${element.type}`)} ${formatEntityId(element.code) ?? ''} ${element.name}, ${riskText(t, element.risk)}`}
          aria-pressed={active}
          onClick={(event) => {
            clearTimeout(inspectTimer.current)
            if (event.detail === 0) inspect(element.key)
            else if (!pointer.current.moved && event.detail === 1) {
              // Do not redraw the graph between the two clicks of a double-click.
              inspectTimer.current = setTimeout(() => inspect(element.key), 500)
            }
          }}
          onDoubleClick={() => {
            clearTimeout(inspectTimer.current)
            if (!pointer.current.moved) navigate(graphHref)
          }}
        />
        <Icon aria-hidden="true" className="pointer-events-none size-7 shrink-0" />
        <span className="pointer-events-none relative min-w-0 flex-1">
          <span className="block text-[9px] font-medium uppercase tracking-wider opacity-75">{t(`entities.${element.type}`)}</span>
          <Link
            to={href}
            className="nodrag nopan pointer-events-auto relative block w-fit max-w-full rounded-sm text-sm font-semibold underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-ring"
            title={element.name}
            aria-label={`${formatEntityId(element.code) ?? ''} ${element.name}`.trim()}
            draggable={false}
            onClick={(event) => {
              // Keyboard activation has detail 0; pointer movement must never become a fast link.
              if (event.detail > 0 && pointer.current.moved) event.preventDefault()
            }}
          >
            {formatEntityId(element.code) || element.name}
          </Link>
          {!minimal && element.code && <span className="block text-xs leading-snug">{element.name}</span>}
          <span className="mt-1 block text-[10px] font-medium opacity-80">{riskText(t, element.risk)}</span>
        </span>
      </div>
    </div>
  )
}
