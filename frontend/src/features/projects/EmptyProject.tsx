import { FolderOpen, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router-dom'
import { Button } from '@/components/ui/button'

/** What the project page gives its tabs. */
export interface ProjectPageContext {
  /** Opens the dialog for the first item; undefined without the right to edit. */
  defineFirstItem?: (opener: HTMLButtonElement) => void
}

/** Says that the project has no items and offers to define the first one; a tab of the project page shows it. */
export function EmptyProject() {
  const { t } = useTranslation()
  const { defineFirstItem } = useOutletContext<ProjectPageContext>()
  return (
    <div className="flex flex-col items-center gap-3 p-6 text-center text-sm text-muted-foreground">
      <FolderOpen aria-hidden="true" className="size-7" />
      <p>{t('workspace.emptyProject')}</p>
      {defineFirstItem && <Button onClick={(event) => defineFirstItem(event.currentTarget)}><Plus />{t('workspace.firstItem')}</Button>}
    </div>
  )
}
