import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ChevronRight, CircleCheck, Flag, Gauge, ShieldCheck, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { CIA_PROPERTIES } from '../assets/ciaProperties'
import { categoryLabel } from '../damage-scenarios/impactScale'
import { EmptyProject } from '../projects/EmptyProject'
import { entityCodes, entityPath, formatEntityId } from '../workspace/entities'
import { ENTITY_ICONS } from '@/lib/entityIcons'
import type { Finding, StepCoverage, Task } from './coverage'
import { STAGES, stepLabel, type Step } from '../projects/stages'
import { StepMark, StepState } from './StepState'

/** Entries of a task that are shown at first, so the tasks after a long one stay in sight. */
const SHOWN = 5

/** The element a task adds, as in the tree, or the rating or decision it asks for. */
const TASK_ICONS: Record<Task, LucideIcon> = {
  define: ENTITY_ICONS.items,
  addAsset: ENTITY_ICONS.assets,
  declareProperties: ShieldCheck,
  addDamage: ENTITY_ICONS['damage-scenarios'],
  rateImpact: Gauge,
  addThreat: ENTITY_ICONS['threat-scenarios'],
  addPath: ENTITY_ICONS['attack-paths'],
  rateFeasibility: Gauge,
  decide: Flag,
}

interface CoverageFindingsProps {
  projectId: string
  coverage: StepCoverage
  /** The step to work on; undefined once nothing is open. */
  next?: Step
  /** Whether the project has several items, so the entries name theirs. */
  severalItems: boolean
  onSelect: (step: Step) => void
}

type Entry = { finding: Finding; item: string }

/** The work of the selected step: what is open by task, each entry with a link to where it is done, then the notes. */
export function CoverageFindings({ projectId, coverage, next, severalItems, onSelect }: CoverageFindingsProps) {
  const { t } = useTranslation()
  const { step, items, status, total, covered } = coverage
  const number = STAGES.findIndex(({ key }) => key === step) + 1
  const before = number > 0 ? STAGES[number - 2] : STAGES[STAGES.length - 1]
  const entries = (of: 'gaps' | 'hints'): Entry[] => items.flatMap((entry) => entry[of].map((finding) => ({ finding, item: entry.item.name })))
  const gaps = entries('gaps')
  const hints = entries('hints')
  const noItems = step === 'items' && gaps.length === 0 && covered < total && status !== 'LOADING'
  const tasks = [...new Set(gaps.flatMap(({ finding }) => finding.task ?? []))]
  const list = { projectId, nameItems: severalItems }
  return (
    <section aria-labelledby="coverage-findings" className="@container overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 py-4">
        <StepMark coverage={coverage} />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="coverage-findings" className="font-medium">{t(stepLabel(step))}</h2>
            <StepState coverage={coverage} next={step === next} />
          </div>
          <p className="mt-1 text-sm">{t(`ui:coverage.steps.${step}.explanation`)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t(`ui:coverage.steps.${step}.description`)}</p>
        </div>
        <p className="order-first w-full text-[11px] font-medium tracking-wide text-muted-foreground uppercase @lg:order-none @lg:w-auto @lg:leading-6">
          {step === next ? t('ui:coverage.next') : number > 0 && t('ui:coverage.stepNumber', { number, total: STAGES.length })}
        </p>
      </div>
      {status === 'DONE' && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t bg-muted/30 px-5 py-2.5 text-sm">
          <p className="flex min-h-7 items-center gap-2 text-muted-foreground">
            <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />{t(total === 0 ? 'ui:coverage.noRisks' : next ? 'ui:coverage.noGaps' : 'ui:coverage.allDone')}
          </p>
          {next && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onSelect(next)}>
              {t('ui:coverage.continue', { step: t(stepLabel(next)) })}<ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
      {total === 0 && status === 'NOT_STARTED' && before && <p className="border-t bg-muted/30 px-5 py-3 text-sm text-muted-foreground">{t('ui:coverage.buildsOn', { step: t(before.label) })}</p>}
      {step === 'treatment' && gaps.length > 0 && <p className="border-t bg-muted/30 px-5 py-3 text-sm text-muted-foreground">{t('ui:coverage.treatmentUnavailable')}</p>}
      {noItems && <div className="border-t"><EmptyProject /></div>}
      {tasks.map((task) => (
        <FindingList
          key={`${step}/${task}`}
          {...list}
          icon={TASK_ICONS[task]}
          title={t(`ui:coverage.tasks.${task}.title`)}
          guide={t(`ui:coverage.tasks.${task}.guide`)}
          count="open"
          entries={gaps.filter(({ finding }) => finding.task === task)}
        />
      ))}
      {hints.length > 0 && (
        <FindingList key={`${step}/hints`} {...list} icon={TriangleAlert} title={t('ui:coverage.tasks.check.title')} guide={t('ui:coverage.tasks.check.guide')} count="hintTitle" entries={hints} />
      )}
    </section>
  )
}

interface FindingListProps {
  projectId: string
  nameItems: boolean
  icon: LucideIcon
  title: string
  /** What to do or to ask for each entry. */
  guide: string
  /** Text of the number of entries: open work, or notes that are not counted as open. */
  count: 'open' | 'hintTitle'
  entries: Entry[]
}

function FindingList({ projectId, nameItems, icon: Icon, title, guide, count, entries }: FindingListProps) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  // One more entry takes no more space than the button.
  const shown = all || entries.length <= SHOWN + 1 ? entries : entries.slice(0, SHOWN)
  return (
    <section aria-label={title} className="border-t text-sm">
      <div className="flex items-start gap-3 border-b bg-muted/50 px-5 py-2.5">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="font-medium">{title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{guide}</p>
        </div>
        <span className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">{t(`ui:coverage.${count}`, { count: entries.length })}</span>
      </div>
      <ul className="divide-y">
        {shown.map(({ finding, item }) => <FindingRow key={`${finding.entity.id}/${finding.tab}`} projectId={projectId} finding={finding} item={nameItems && finding.type !== 'items' ? item : undefined} />)}
      </ul>
      {shown.length < entries.length && (
        <div className="border-t px-3 py-1.5">
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setAll(true)}>{t('ui:coverage.showAll', { count: entries.length })}</Button>
        </div>
      )}
    </section>
  )
}

function FindingRow({ projectId, finding: { type, entity, tab, detail }, item }: { projectId: string; finding: Finding; item?: string }) {
  const { t } = useTranslation()
  const missing = detail?.kind === 'INCOMPLETE' ? detail.fields.map((field) => t(field))
    : detail?.kind === 'UNRATED' ? detail.categories.map((category) => t(categoryLabel(category) ?? ''))
    : []
  const text = () => {
    switch (detail?.kind) {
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
      <Link to={`${entityPath(projectId, type, entity.id)}${tab && `/${tab}`}`} className="group flex min-h-11 items-center gap-3 px-5 py-2 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
        <span className="flex min-w-0 flex-1 flex-col gap-x-3 gap-y-1 @lg:flex-row @lg:items-center">
          <span className="min-w-0 flex-1">
            <span className="block truncate" title={entity.name}>
              {entity.code && <><span className="font-mono text-xs text-muted-foreground">{formatEntityId(entity.code)}</span>{' '}</>}
              {entity.name}
            </span>{' '}
            {item && <span className="block truncate text-xs text-muted-foreground">{item}</span>}
          </span>{' '}
          {missing.length > 0 && (
            <span className="flex flex-wrap gap-1 @lg:max-w-3/5 @lg:justify-end">
              <span className="sr-only">{t('ui:coverage.missing')}</span>{' '}
              {missing.map((name, index) => <span key={name} className="rounded-md border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">{name}{index < missing.length - 1 && <span className="sr-only">, </span>}</span>)}
            </span>
          )}
          {note && <span className="text-xs text-muted-foreground @lg:max-w-1/2 @lg:text-right">{note}</span>}
        </span>
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
      </Link>
    </li>
  )
}
