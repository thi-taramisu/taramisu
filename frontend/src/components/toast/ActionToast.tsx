import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

const TOAST_TONES = {
  success: { icon: CircleCheck, className: 'bg-primary/10 text-primary' },
  info: { icon: Info, className: 'bg-muted text-muted-foreground' },
  error: { icon: CircleAlert, className: 'bg-destructive/10 text-destructive' },
} satisfies Record<string, { icon: LucideIcon; className: string }>

export interface ToastAction {
  label: string
  icon?: LucideIcon
  onClick: () => void
}

export interface ActionToastProps {
  /** Sonner's id of the toast, to close it when the action is chosen. */
  id: string | number
  tone: keyof typeof TOAST_TONES
  /** Replaces the icon of the tone, e.g. a link icon for "linked". */
  icon?: LucideIcon
  title: string
  description?: string
  action?: ToastAction
}

/** Toast card in the style of the shadcn cards: tinted icon, title, muted description and an optional action (ADR 0007). */
export function ActionToast({ id, tone, icon, title, description, action }: ActionToastProps) {
  const { icon: toneIcon, className } = TOAST_TONES[tone]
  const Icon = icon ?? toneIcon
  const ActionIcon = action?.icon
  return (
    <div className="flex w-(--width) items-center gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg">
      <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-full ${className}`}>
        <Icon className="size-4" />
      </span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="text-sm font-medium leading-snug">{title}</p>
        {description && <p className="text-xs leading-snug text-muted-foreground">{description}</p>}
      </div>
      {action && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          onClick={() => {
            toast.dismiss(id)
            action.onClick()
          }}
        >
          {ActionIcon && <ActionIcon aria-hidden="true" />}
          {action.label}
        </Button>
      )}
    </div>
  )
}
