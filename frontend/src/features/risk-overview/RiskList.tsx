import { useState, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { FEASIBILITY, FEASIBILITY_DOT_CLASSES } from '../attack-paths/attackFeasibility'
import { IMPACT_DOT_CLASSES, categoryLabel, impactLabel } from '../damage-scenarios/impactScale'
import { RiskBadge } from '../items/RiskBadge'
import { EntityLink } from '../workspace/EntityLink'
import { entityPath, entityTitle } from '../workspace/entities'
import type { ItemRisks, RatedThreat } from './riskOverview'

/** The threat scenarios of each item from the highest risk down; a row opens what its risk comes from. */
export function RiskList({ projectId, items }: { projectId: string; items: ItemRisks[] }) {
  const { t } = useTranslation()
  const heading = 'h-9 text-[11px] font-medium tracking-wide text-muted-foreground uppercase'
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table className="min-w-120 table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(heading, 'w-16 pl-5')}>{t('ui:risk')}</TableHead>
            <TableHead scope="col" className={heading}>{t('entities.threat-scenarios')}</TableHead>
            <TableHead scope="col" className={cn(heading, 'w-28')}>{t('ui:category')}</TableHead>
            <TableHead scope="col" className={cn(heading, 'w-28')}>{t('navigation.tabs.treatment')}</TableHead>
            <TableHead scope="col" className="w-11"><span className="sr-only">{t('ui:riskSummary.details')}</span></TableHead>
          </TableRow>
        </TableHeader>
        {items.map(({ item, rated, notRated }) => (
          <TableBody key={item.id} className="border-b last:border-b-0">
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead scope="rowgroup" colSpan={5} className="h-9 pl-5">
                <Link to={entityPath(projectId, 'items', item.id)} className="hover:underline">{item.name}</Link>
              </TableHead>
            </TableRow>
            {rated.map((threat) => <ThreatRow key={threat.threat.id} projectId={projectId} row={threat} />)}
            {notRated.length > 0 && <NotRatedRows projectId={projectId} item={item} threats={notRated} />}
          </TableBody>
        ))}
      </Table>
    </div>
  )
}

/** The whole row toggles for the pointer; links in it keep their own click. */
function useRowToggle() {
  const [open, setOpen] = useState(false)
  const onClick = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target as HTMLElement).closest('a')) setOpen(!open)
  }
  return { open, onClick }
}

/** The click reaches the row, which toggles. */
function RowToggle({ open, name }: { open: boolean; name: string }) {
  const { t } = useTranslation()
  return (
    <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-expanded={open} aria-label={t(open ? 'navigation.collapseElement' : 'navigation.expandElement', { name })}>
      <ChevronRight aria-hidden="true" className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
    </Button>
  )
}

function ThreatRow({ projectId, row }: { projectId: string; row: RatedThreat }) {
  const { t } = useTranslation()
  const { open, onClick } = useRowToggle()
  return (
    <>
      <TableRow onClick={onClick} className={cn('cursor-pointer', open && 'border-b-0')}>
        <TableCell className="pl-5"><RiskBadge value={row.risk} prefix="" /></TableCell>
        <TableCell className="truncate" title={row.threat.name}>
          <EntityLink projectId={projectId} type="threat-scenarios" entity={row.threat} tab="risks" />
        </TableCell>
        <TableCell className="truncate">{row.categories.map((category) => t(categoryLabel(category) ?? '')).join(', ')}</TableCell>
        <TableCell className={row.treatment?.length === 0 ? 'font-medium' : 'text-muted-foreground'}>
          {row.treatment?.length === 0 ? t('ui:open') : (row.treatment?.map((option) => t(`ui:treatmentOptions.${option}`)).join(', ') ?? '–')}
        </TableCell>
        <TableCell><RowToggle open={open} name={entityTitle(row.threat)} /></TableCell>
      </TableRow>
      {open && (
        <TableRow className="hover:bg-transparent">
          <TableCell />
          <TableCell colSpan={4} className="pt-0 pb-4 whitespace-normal">
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 pt-1">
              <Detail label={t('entities.damage-scenarios')} level={<Level dot={IMPACT_DOT_CLASSES[row.impact]} label={t(impactLabel(row.impact) ?? '')} />}>
                {row.damageScenarios.map((scenario) => <div key={scenario.id}><EntityLink projectId={projectId} type="damage-scenarios" entity={scenario} tab="impact" /></div>)}
              </Detail>
              <Detail label={t('entities.attack-paths')} level={<Level dot={FEASIBILITY_DOT_CLASSES[row.feasibility]} label={t(FEASIBILITY[row.feasibility].label)} />}>
                <EntityLink projectId={projectId} type="attack-paths" entity={row.attackPath} tab="rating" />
              </Detail>
              <Detail label={t('entities.assets')}>
                {row.causes.map(({ asset, property }) => (
                  <div key={`${asset.id}/${property}`}>
                    <EntityLink projectId={projectId} type="assets" entity={asset} /> <span className="font-mono text-xs text-muted-foreground">{property}</span>
                  </div>
                ))}
              </Detail>
            </dl>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

function Detail({ label, level, children }: { label: string; level?: ReactNode; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex items-start gap-4">
        <div className="min-w-0 flex-1">{children}</div>
        {level}
      </dd>
    </>
  )
}

function Level({ dot, label }: { dot: string; label: string }) {
  return (
    <span className="flex w-36 shrink-0 items-center gap-2">
      <span aria-hidden="true" className={cn('size-2 rounded-full', dot)} />
      {label}
    </span>
  )
}

/** Threat scenarios without a risk value, folded at the end of their item; their page says what is missing. */
function NotRatedRows({ projectId, item, threats }: { projectId: string; item: ItemRisks['item']; threats: ItemRisks['notRated'] }) {
  const { t } = useTranslation()
  const { open, onClick } = useRowToggle()
  const label = t('ui:riskSummary.notRated', { count: threats.length })
  return (
    <>
      <TableRow onClick={onClick} className="cursor-pointer text-muted-foreground">
        <TableCell />
        <TableCell colSpan={3}>{label}</TableCell>
        <TableCell><RowToggle open={open} name={`${label}, ${item.name}`} /></TableCell>
      </TableRow>
      {open && threats.map((threat) => (
        <TableRow key={threat.id}>
          <TableCell className="pl-5 text-muted-foreground">–</TableCell>
          <TableCell colSpan={4} className="truncate">
            <EntityLink projectId={projectId} type="threat-scenarios" entity={threat} tab="risks" />
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}
