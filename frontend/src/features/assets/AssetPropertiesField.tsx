import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import type { AssetRelations, CiaProperty } from '../../api/models/asset'
import { ChoiceCard } from '../workspace/ChoiceCard'
import { entityCodes } from '../workspace/entities'
import { CIA_PROPERTIES, propertyExample } from './ciaProperties'

/** One C / I / A property in the form; `description` is kept while the property is not declared. */
export interface PropertyValue {
  declared: boolean
  description: string
  /** Assessed as not relevant; only counts while the property is not declared. */
  excluded: boolean
  reason: string
}

export type PropertyValues = Record<CiaProperty, PropertyValue>

interface AssetPropertiesFieldProps {
  idPrefix: string
  value: PropertyValues
  onChange: (property: CiaProperty, value: PropertyValue) => void
  relations: AssetRelations
  /** The asset's Relations tab, where the links of a locked property are removed. */
  relationsPath: string
  /** Whether the damage scenarios a property leads to are known; without the scenarios no usage is shown. */
  showUsage?: boolean
}

/**
 * Part of the Definition form ("Asset Definition" wireframe): the declared cybersecurity properties [RQ-15-02, WP-15-02].
 * First the choice as cards, as in the create dialog; below, one full-width row per declared property for its reason.
 */
export function AssetPropertiesField({ idPrefix, value, onChange, relations, relationsPath, showUsage = true }: AssetPropertiesFieldProps) {
  const { t } = useTranslation()
  // A try to deselect a locked property opens its explanation, so nobody has to find the lock first.
  const [explained, setExplained] = useState<CiaProperty>()
  const properties = CIA_PROPERTIES.map((property) => {
    const damageScenarios = relations.damageScenarios.filter((ds) => ds.linkedProperties.includes(property.value))
    const id = `${idPrefix}-${property.value}`
    return {
      ...property,
      current: value[property.value],
      damageScenarios,
      threats: relations.threatScenarios.filter((ts) => ts.targetedProperties.includes(property.value)),
      // Removing a property would remove its links, so they are removed on the Relations tab first.
      locked: value[property.value].declared && damageScenarios.length > 0,
      id,
      hintId: `${id}-hint`,
      usageId: `${id}-usage`,
    }
  })
  const declared = properties.filter(({ current }) => current.declared)
  const undeclared = properties.filter(({ current }) => !current.declared)
  return (
    // Looks like the other sections of the form (WorkspaceFormSection), but stays a fieldset that names the checkboxes.
    <fieldset aria-describedby={`${idPrefix}-properties-hint`} className="min-w-0 rounded-xl border bg-card text-card-foreground">
      <legend className="sr-only">{t('ui:cybersecurityProperties')}</legend>
      <div className="grid gap-1 border-b px-4 py-3">
        <p aria-hidden="true" className="text-sm font-semibold">{t('ui:cybersecurityProperties')}</p>
        <p id={`${idPrefix}-properties-hint`} className="text-xs text-muted-foreground">
          {t('ui:assetPage.propertiesExplanation')}
        </p>
      </div>
      <div className="grid gap-4 p-4">
        <div className="grid gap-3 @2xl:grid-cols-3">
          {properties.map(({ value: property, label, hint, example, current, locked, damageScenarios, threats, id, hintId, usageId }) => {
            // Explains why a linked property cannot be removed; nothing to say about one without links.
            const usage = showUsage && damageScenarios.length > 0
            const usageText = threats.length > 0
              ? t('ui:assetPage.leadsToTargeted', { codes: entityCodes(damageScenarios), threats: entityCodes(threats) })
              : t('ui:assetPage.leadsTo', { codes: entityCodes(damageScenarios) })
            return (
              <Fragment key={property}>
                <ChoiceCard
                  controlId={id}
                  badge={property}
                  title={t(label)}
                  hint={t(hint)}
                  hintId={hintId}
                  help={propertyExample(t, label, example)}
                  lock={locked ? {
                    label: t('ui:assetPage.lockedLabel', { property: t(label) }),
                    title: t('ui:assetPage.lockedTitle'),
                    open: explained === property,
                    onOpenChange: (open) => setExplained(open ? property : undefined),
                    content: (
                      <div className="grid gap-1.5 text-xs">
                        {usage && <p>{usageText}</p>}
                        <p className="text-muted-foreground">{t('ui:assetPage.unlockHint')}</p>
                        <Link to={relationsPath} className="w-fit font-medium underline underline-offset-2">{t('ui:assetPage.openRelations')}</Link>
                      </div>
                    ),
                  } : undefined}
                  control={
                    <Checkbox
                      id={id}
                      checked={current.declared}
                      aria-disabled={locked}
                      aria-describedby={usage ? `${hintId} ${usageId}` : hintId}
                      className={locked ? 'opacity-70' : undefined}
                      onCheckedChange={(checked) => {
                        if (locked) setExplained(property)
                        else onChange(property, { ...current, declared: checked === true })
                      }}
                    />
                  }
                />
                {usage && (
                  // Not on the card, the lock opens it; screen readers also get it as the description of the checkbox.
                  <p id={usageId} className="sr-only">
                    {usageText}
                  </p>
                )}
              </Fragment>
            )
          })}
        </div>
        {declared.length > 0 && (
          <div className="grid gap-3 border-t pt-4">
            <p className="text-sm font-medium">{t('ui:rationale')}</p>
            {declared.map(({ value: property, label, current }) => (
              <div key={property} className="grid gap-x-4 gap-y-1.5 @lg:grid-cols-[10rem_minmax(0,1fr)]">
                <p aria-hidden="true" className="flex items-center gap-2 text-sm font-medium @lg:pt-1.5">
                  <span className="flex size-7 items-center justify-center rounded-md bg-primary/15 font-mono text-xs text-primary">{property}</span>
                  {t(label)}
                </p>
                <div className="grid gap-1.5">
                  <Textarea
                    rows={2}
                    className="min-h-0"
                    aria-label={t('ui:assetPage.propertyDescription', { property: t(label) })}
                    value={current.description}
                    placeholder={t('ui:assetPage.propertyDescriptionPlaceholder')}
                    onChange={(event) => onChange(property, { ...current, description: event.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        {undeclared.length > 0 && (
          <div className="grid gap-3 border-t pt-4">
            <p className="text-sm font-medium">{t('ui:assetPage.notSelected')}</p>
            {undeclared.map(({ value: property, label, current, id }) => (
              <div key={property} className="grid gap-x-4 gap-y-1.5 @lg:grid-cols-[10rem_minmax(0,1fr)]">
                <p aria-hidden="true" className="flex items-center gap-2 text-sm font-medium">
                  <span className="flex size-7 items-center justify-center rounded-md bg-muted font-mono text-xs text-muted-foreground">{property}</span>
                  {t(label)}
                </p>
                <div className="grid gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    {/* A toggle button, so the checkboxes of the form stay the declaration of a property. */}
                    <Button
                      type="button"
                      size="sm"
                      variant={current.excluded ? 'default' : 'outline'}
                      aria-pressed={current.excluded}
                      aria-label={t('ui:assetPage.notRelevantProperty', { property: t(label) })}
                      onClick={() => onChange(property, { ...current, excluded: !current.excluded })}
                    >
                      {t('ui:assetPage.notRelevant')}
                    </Button>
                    {!current.excluded && <span className="text-xs text-muted-foreground">{t('ui:assetPage.unassessed')}</span>}
                  </div>
                  {current.excluded && (
                    <Textarea
                      rows={2}
                      className="min-h-0"
                      aria-label={t('ui:assetPage.exclusionReason', { property: t(label) })}
                      aria-describedby={current.reason.trim() ? undefined : `${id}-reason-missing`}
                      placeholder={t('ui:assetPage.exclusionReason', { property: t(label) })}
                      value={current.reason}
                      onChange={(event) => onChange(property, { ...current, reason: event.target.value })}
                    />
                  )}
                  {current.excluded && !current.reason.trim() && (
                    <p id={`${id}-reason-missing`} className="text-xs text-muted-foreground">{t('ui:assetPage.reasonMissing')}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </fieldset>
  )
}
