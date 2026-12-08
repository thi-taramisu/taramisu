import { CircleAlert, CircleCheck, Info, X, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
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
  /** Buttons below the text that each close the toast, e.g. an undo. */
  actions?: ToastAction[]
}

function ActionButton({ id, action }: { id: string | number; action: ToastAction }) {
  const Icon = action.icon
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        toast.dismiss(id)
        action.onClick()
      }}
    >
      {Icon && <Icon aria-hidden="true" />}
      {action.label}
    </Button>
  )
}

/** Toast card in the style of the shadcn cards: tinted icon, title, muted description and optional actions (ADR 0008). */
export function ActionToast({ id, tone, icon, title, description, actions = [] }: ActionToastProps) {
  const { t } = useTranslation()
  const { icon: toneIcon, className } = TOAST_TONES[tone]
  const Icon = icon ?? toneIcon
  return (
    <div className="grid w-(--width) max-w-[calc(100vw-2rem)] gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-full ${className}`}>
          <Icon className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5 pt-1.5">
          <p className="text-sm font-medium leading-snug wrap-anywhere">{title}</p>
          {description && <p className="text-xs leading-snug wrap-anywhere text-muted-foreground">{description}</p>}
        </div>
        <Button type="button" variant="ghost" size="icon-xs" className="shrink-0"
          aria-label={t('feedback.dismiss')} onClick={() => toast.dismiss(id)}>
          <X aria-hidden="true" />
        </Button>
      </div>
      {/* Below the text, so long titles keep the full width; right-aligned like the buttons of a dialog. */}
      {actions.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">
          {actions.map((action) => <ActionButton key={action.label} id={id} action={action} />)}
        </div>
      )}
    </div>
  )
}
