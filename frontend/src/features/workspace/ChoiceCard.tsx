import type { ReactNode } from 'react'

interface ChoiceCardProps {
  /** The shadcn radio group item; `controlId` is its id. */
  control: ReactNode
  controlId: string
  title: string
  /** Shown small behind the title, e.g. the work product the choice refers to. */
  reference?: string
  /** One sentence that explains the choice, read as the description of the control. */
  hint: string
  hintId: string
}

/** A choice as a card: a click anywhere on the card changes the control, and the explanation is part of the choice. */
export function ChoiceCard({ control, controlId, title, reference, hint, hintId }: ChoiceCardProps) {
  return (
    <div className="relative grid content-start gap-2 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/50 has-data-checked:border-primary has-data-checked:bg-primary/5 has-data-checked:ring-1 has-data-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:pointer-events-none has-disabled:opacity-60">
      <div className="flex items-center justify-between gap-2">
        {/* Its click area covers the whole card. */}
        <label htmlFor={controlId} className="flex cursor-pointer flex-wrap items-baseline gap-x-2 text-sm font-medium after:absolute after:inset-0 after:rounded-lg">
          {title}
          {/* The space keeps the title and the reference apart in the accessible name, whatever the layout. */}
          {reference && ' '}
          {reference && <span className="text-xs font-normal text-muted-foreground">{reference}</span>}
        </label>
        {/* Above the click area of the card, so the control itself also takes clicks directly. */}
        <span className="relative z-10 flex">{control}</span>
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  )
}
