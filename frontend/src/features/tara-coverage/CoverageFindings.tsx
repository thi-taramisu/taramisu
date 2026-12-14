import { useTranslation } from 'react-i18next'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CIA_PROPERTIES } from '../assets/ciaProperties'
import { categoryLabel } from '../damage-scenarios/impactScale'
import { entityCodes, entityPath, formatEntityId } from '../workspace/entities'
import type { Finding, StepCoverage } from './coverage'

/** What the selected step is still missing, by item, with links to where it is done. */
export function CoverageFindings({ projectId, coverage: { step, items, total, covered }, number, next }: { projectId: string; coverage: StepCoverage; number: number; next: boolean }) {
  const { t } = useTranslation()
  const gaps = total - covered
  return (
    <section aria-labelledby="coverage-findings" className="overflow-hidden rounded-lg border">
      <header className="px-5 py-3">
        <p className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{next ? t('ui:coverage.next') : t('ui:coverage.stepNumber', { number })}</p>
        <h2 id="coverage-findings" className="text-sm font-medium">
          {gaps > 0 ? t(`ui:coverage.steps.${step}.gap`) : t('ui:coverage.noGaps')}
        </h2>
        <p className="text-sm text-muted-foreground">{t(`ui:coverage.steps.${step}.description`)}</p>
      </header>
      {items.map(({ item, gaps: open, hints }) => (
        <div key={item.id} className="border-t text-sm">
          {/* The first steps are about the items themselves. */}
          {step !== 'items' && step !== 'assets' && (
            <h3 className="flex h-9 items-center border-b bg-muted/50 px-5 font-medium">
              <Link to={entityPath(projectId, 'items', item.id)} className="truncate hover:underline">{item.name}</Link>
            </h3>
          )}
          <ul className="divide-y">
            {open.map((finding) => <FindingRow key={finding.entity.id} projectId={projectId} finding={finding} />)}
            {hints.map((finding) => <FindingRow key={finding.entity.id} projectId={projectId} finding={finding} hint />)}
          </ul>
        </div>
      ))}
    </section>
  )
}

function FindingRow({ projectId, finding: { type, entity, tab, detail }, hint = false }: { projectId: string; finding: Finding; hint?: boolean }) {
  const { t } = useTranslation()
  const text = () => {
    switch (detail?.kind) {
      case 'INCOMPLETE': return t('ui:coverage.incomplete', { fields: detail.fields.map((field) => t(field)).join(', ') })
      case 'UNRATED': return t('ui:coverage.unrated', { categories: detail.categories.map((category) => t(categoryLabel(category) ?? '')).join(', ') })
      case 'UNUSED_PROPERTIES': return t('ui:coverage.unusedProperties', { properties: CIA_PROPERTIES.filter(({ value }) => detail.properties.includes(value)).map(({ label }) => t(label)).join(', ') })
      case 'UNASSIGNED': return t('navigation.unassigned')
      case 'UNTARGETED': return t('ui:coverage.untargeted', { damageScenarios: entityCodes(detail.damageScenarios) })
      case 'PARTLY_OPEN': return t('ui:riskSummary.partlyOpen')
      default: return null
    }
  }
  const note = text()
  return (
    <li>
      <Link to={`${entityPath(projectId, type, entity.id)}${tab && `/${tab}`}`} className="group flex min-h-10 items-center gap-3 px-5 py-2 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
        <span className="min-w-0 flex-1 truncate" title={entity.name}>
          {entity.code && <><span className="font-mono text-xs text-muted-foreground">{formatEntityId(entity.code)}</span>{' '}</>}
          {entity.name}
        </span>
        {note && (
          <span className="flex max-w-1/2 items-center gap-1.5 text-right text-muted-foreground">
            {hint && <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />}
            {note}
          </span>
        )}
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}
