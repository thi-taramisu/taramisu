import { useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { EntityRef } from '@/api/models/tree'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { categoryLabel } from '../damage-scenarios/impactScale'
import { RiskBadge } from '../items/RiskBadge'
import { EntityLink } from '../workspace/EntityLink'
import { entityCodes, entityPath, entityTitle } from '../workspace/entities'
import { RiskDetails } from './RiskDetails'
import type { ItemRisks, RatedThreat } from './riskOverview'
import { UncertaintyMark } from './Uncertainties'

/** The threat scenarios of each item from the highest risk down; a row opens what its risk comes from. */
export function RiskList({ projectId, items }: { projectId: string; items: ItemRisks[] }) {
  const { t } = useTranslation()
  const heading = 'h-9 text-[11px] font-medium tracking-wide text-muted-foreground uppercase'
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table className="min-w-120 table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(heading, 'w-20 pl-5')}>{t('ui:risk')}</TableHead>
            <TableHead scope="col" className={heading}>{t('entities.threat-scenarios')}</TableHead>
            <TableHead scope="col" className={cn(heading, 'w-28')}>{t('ui:category')}</TableHead>
            <TableHead scope="col" className={cn(heading, 'w-28')}>{t('navigation.tabs.treatment')}</TableHead>
            <TableHead scope="col" className="w-11"><span className="sr-only">{t('ui:riskSummary.details')}</span></TableHead>
          </TableRow>
        </TableHeader>
        {items.map(({ item, rated, notCounted, notRated }) => (
          <TableBody key={item.id} className="border-b last:border-b-0">
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead scope="rowgroup" colSpan={5} className="h-9 pl-5">
                <Link to={entityPath(projectId, 'items', item.id)} className="hover:underline">{item.name}</Link>
              </TableHead>
            </TableRow>
            {rated.map((threat) => <ThreatRow key={threat.threat.id} projectId={projectId} row={threat} />)}
            {notCounted.length > 0 && (
              <FoldedRows
                projectId={projectId}
                item={item}
                label={t('ui:riskSummary.notCounted', { count: notCounted.length })}
                rows={notCounted.map(({ threat, damageScenarios }) => ({ threat, reason: t('ui:coverage.untargeted', { damageScenarios: entityCodes(damageScenarios) }) }))}
              />
            )}
            {notRated.length > 0 && (
              <FoldedRows projectId={projectId} item={item} label={t('ui:riskSummary.notRated', { count: notRated.length })} rows={notRated.map((threat) => ({ threat }))} />
            )}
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
      <TableRow onClick={onClick} className={cn('cursor-pointer', open && 'border-b-0 bg-muted/30')}>
        <TableCell className="pl-5">
          <span className="flex items-center gap-1">
            <RiskBadge value={row.risk} prefix="" />
            <UncertaintyMark uncertainties={row.uncertainties} />
          </span>
        </TableCell>
        <TableCell className="truncate" title={row.threat.name}>
          <EntityLink projectId={projectId} type="threat-scenarios" entity={row.threat} tab="risks" />
        </TableCell>
        <TableCell className="truncate">{row.categories.map((category) => t(categoryLabel(category) ?? '')).join(', ')}</TableCell>
        <TableCell className={row.treatment.open ? 'font-medium' : 'text-muted-foreground'}>
          {row.treatment.open
            ? t(row.treatment.options.length ? 'ui:riskSummary.partlyOpen' : 'ui:open')
            : row.treatment.options.map((option) => t(`ui:treatmentOptions.${option}`)).join(', ')}
        </TableCell>
        <TableCell><RowToggle open={open} name={entityTitle(row.threat)} /></TableCell>
      </TableRow>
      {open && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={5} className="p-0 whitespace-normal">
            <RiskDetails projectId={projectId} row={row} />
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

interface FoldedRowsProps {
  projectId: string
  item: EntityRef
  label: string
  rows: { threat: EntityRef; reason?: string }[]
}

/** Threat scenarios without a risk value that counts, folded at the end of their item; their page says what is missing. */
function FoldedRows({ projectId, item, label, rows }: FoldedRowsProps) {
  const { open, onClick } = useRowToggle()
  return (
    <>
      <TableRow onClick={onClick} className="cursor-pointer text-muted-foreground">
        <TableCell />
        <TableCell colSpan={3}>{label}</TableCell>
        <TableCell><RowToggle open={open} name={`${label}, ${item.name}`} /></TableCell>
      </TableRow>
      {open && rows.map(({ threat, reason }) => (
        <TableRow key={threat.id}>
          <TableCell className="pl-5 text-muted-foreground">–</TableCell>
          <TableCell colSpan={reason ? 1 : 4} className="truncate" title={threat.name}>
            <EntityLink projectId={projectId} type="threat-scenarios" entity={threat} tab="risks" />
          </TableCell>
          {reason && <TableCell colSpan={3} className="whitespace-normal text-muted-foreground">{reason}</TableCell>}
        </TableRow>
      ))}
    </>
  )
}
