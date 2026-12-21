import { CircleQuestionMark, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'

interface HelpPopoverProps {
  /** Accessible name of the button, e.g. "Example of item and component". */
  label: string
  title: string
  /** A question mark by default; e.g. a lock where the help explains why a choice is locked. */
  icon?: LucideIcon
  children: ReactNode
  /** Set to open it from elsewhere, e.g. when a locked choice is clicked. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Classes for the button, e.g. to mark it while it is open. */
  className?: string
  align?: 'start' | 'end'
}

/** Help on demand next to a field: a small icon button that opens it, also by touch and keyboard. */
export function HelpPopover({ label, title, icon: Icon = CircleQuestionMark, children, open, onOpenChange, className, align = 'start' }: HelpPopoverProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={label} className={cn('text-muted-foreground', className)}>
          <Icon aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-80">
        <PopoverHeader>
          <PopoverTitle>{title}</PopoverTitle>
        </PopoverHeader>
        {children}
      </PopoverContent>
    </Popover>
  )
}
