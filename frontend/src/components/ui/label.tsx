"use client"

import * as React from "react"
import { useTranslation } from "react-i18next"
import { cn } from "cn"
import { Label as LabelPrimitive } from "radix-ui"

function Label({
  className,
  children,
  required,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & { required?: boolean }) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        required && "gap-1",
        className
      )}
      {...props}
    >
      {children}
      {required && <RequiredMark />}
    </LabelPrimitive.Root>
  )
}

/** The associated control exposes its required state to assistive technology. */
function RequiredMark() {
  return <span aria-hidden="true" data-slot="required-mark" className="shrink-0 font-semibold text-destructive after:content-['*']" />
}

function RequiredFieldsHint() {
  const { t } = useTranslation()
  return <p className="flex items-center gap-1 text-xs text-muted-foreground"><RequiredMark /> {t('ui:requiredField')}</p>
}

export { Label, RequiredFieldsHint, RequiredMark }
