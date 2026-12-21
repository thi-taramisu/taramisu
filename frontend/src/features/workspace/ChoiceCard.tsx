import { Lock } from 'lucide-react'
import type { ReactNode } from 'react'

interface ChoiceCardProps {
  /** The shadcn radio group item or checkbox; `controlId` is its id. */
  control: ReactNode
  controlId: string
  title: string
  /** Shown small behind the title, e.g. the work product the choice refers to. */
  reference?: string
  /** Short identifier in the corner, e.g. "C"; hidden from assistive technology. Moves the title below it. */
  badge?: string
  /** One sentence that explains the choice, read as the description of the control. */
  hint: string
  hintId: string
  /** Shows a lock beside the control: the choice cannot be changed at the moment. */
  locked?: boolean
  /** Tooltip of the lock, e.g. why the choice is locked. */
  lockTitle?: string
}

/** A choice as a card: a click anywhere on the card changes the control, and the explanation is part of the choice. */
export function ChoiceCard({ control, controlId, title, reference, badge, hint, hintId, locked = false, lockTitle }: ChoiceCardProps) {
  // Its click area covers the whole card.
  const titleLabel = (
    <label htmlFor={controlId} className="flex cursor-pointer flex-wrap items-baseline gap-x-2 text-sm font-medium after:absolute after:inset-0 after:rounded-lg">
      {title}
      {/* The space keeps the title and the reference apart in the accessible name, whatever the layout. */}
      {reference && ' '}
      {reference && <span className="text-xs font-normal text-muted-foreground">{reference}</span>}
    </label>
  )
  return (
    <div className="group relative grid content-start gap-2 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/50 has-data-checked:border-primary has-data-checked:bg-primary/5 has-data-checked:ring-1 has-data-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:pointer-events-none has-disabled:opacity-60">
      <div className="flex items-center justify-between gap-2">
        {badge ? (
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-md bg-muted font-mono text-xs text-muted-foreground group-has-data-checked:bg-primary/15 group-has-data-checked:text-primary"
          >
            {badge}
          </span>
        ) : (
          titleLabel
        )}
        {/* Above the click area of the card, so the control itself also takes clicks directly. */}
        <span className="relative z-10 flex items-center gap-1.5">
          {locked && <Lock aria-hidden="true" className="size-3.5 text-muted-foreground">{lockTitle && <title>{lockTitle}</title>}</Lock>}
          {control}
        </span>
      </div>
      {badge && titleLabel}
      <p id={hintId} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  )
}
