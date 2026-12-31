import { useTranslation } from 'react-i18next'

/** Field help for the item boundary. It stays visible once the field has text, also in read-only projects. */
export function BoundaryHelp({ id }: { id: string }) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-1 text-xs text-muted-foreground">
      <p id={id}>{t('ui:boundaryHelp')}</p>
      {/* Native details: its summary still works inside a disabled fieldset. */}
      <details>
        <summary className="w-fit cursor-pointer rounded-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          {t('ui:boundaryExampleToggle')}
        </summary>
        <p className="mt-1 border-l-2 pl-3 whitespace-pre-line">{t('ui:boundaryExample')}</p>
      </details>
    </div>
  )
}