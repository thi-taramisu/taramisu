import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CreateAssetDialog } from '../assets/CreateAssetDialog'
import { CreateAttackPathDialog } from '../attack-paths/CreateAttackPathDialog'
import { CreateDamageScenarioDialog } from '../damage-scenarios/CreateDamageScenarioDialog'
import { CreateItemDialog } from '../items/CreateItemDialog'
import { CreateThreatScenarioDialog } from '../threat-scenarios/CreateThreatScenarioDialog'
import { NewElementMenuItem } from './NewElementMenuItem'
import { canShowElements } from '../../api/projectFeatures'
import type { EntityType } from '../../api/models/tree'
import { useTranslation } from 'react-i18next'

interface NewElementMenuProps {
  projectId: string
  projectName: string
  /** Keeps the button in place, e.g. in a read-only project. */
  disabled?: boolean
}

/** "+ New" button above the element tree (Add Items wireframes). */
export function NewElementMenu({ projectId, projectName, disabled = false }: NewElementMenuProps) {
  const { t } = useTranslation()
  const canCreate = (type: EntityType) => canShowElements(projectId, type)
  const [itemDialogOpen, setItemDialogOpen] = useState(false)
  const [assetDialog, setAssetDialog] = useState({ open: false, key: 0 })
  const [damageScenarioDialog, setDamageScenarioDialog] = useState({ open: false, key: 0 })
  const [threatScenarioDialog, setThreatScenarioDialog] = useState({ open: false, key: 0 })
  const [attackPathDialog, setAttackPathDialog] = useState({ open: false, key: 0 })
  // The menu is closed when a dialog opens, so the dialogs return the focus to this button themselves.
  const [newButton, setNewButton] = useState<HTMLButtonElement | null>(null)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={setNewButton} size="sm" disabled={disabled}>
            <Plus aria-hidden="true" />
            {t('navigation.new')}
          </Button>
        </DropdownMenuTrigger>
        {/* Opens away from the sidebar, so most of the tree stays visible. */}
        <DropdownMenuContent align="start" sideOffset={6} collisionPadding={8} className="w-108 max-w-[calc(100vw-1rem)] p-1.5">
          <NewElementMenuItem type="items" onSelect={() => setItemDialogOpen(true)} />
          {/* A new key per opening, so the dialogs start from the item and element of the current page. */}
          {canCreate('assets') && <NewElementMenuItem type="assets" onSelect={() => setAssetDialog(({ key }) => ({ open: true, key: key + 1 }))} />}
          {canCreate('damage-scenarios') && (
            <NewElementMenuItem type="damage-scenarios" onSelect={() => setDamageScenarioDialog(({ key }) => ({ open: true, key: key + 1 }))} />
          )}
          {canCreate('threat-scenarios') && (
            <NewElementMenuItem type="threat-scenarios" onSelect={() => setThreatScenarioDialog(({ key }) => ({ open: true, key: key + 1 }))} />
          )}
          {canCreate('attack-paths') && (
            <NewElementMenuItem type="attack-paths" onSelect={() => setAttackPathDialog(({ key }) => ({ open: true, key: key + 1 }))} />
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateItemDialog
        projectId={projectId}
        projectName={projectName}
        open={itemDialogOpen}
        onOpenChange={setItemDialogOpen}
        returnFocusTo={newButton}
      />
      {/* Mounted from the first opening on, so closed dialogs load nothing on every page. */}
      {assetDialog.key > 0 && (
        <CreateAssetDialog
          key={`asset-${assetDialog.key}`}
          projectId={projectId}
          projectName={projectName}
          open={assetDialog.open}
          onOpenChange={(open) => setAssetDialog((prev) => ({ ...prev, open }))}
          returnFocusTo={newButton}
        />
      )}
      {damageScenarioDialog.key > 0 && (
        <CreateDamageScenarioDialog
          key={`damage-scenario-${damageScenarioDialog.key}`}
          projectId={projectId}
          projectName={projectName}
          open={damageScenarioDialog.open}
          onOpenChange={(open) => setDamageScenarioDialog((prev) => ({ ...prev, open }))}
          returnFocusTo={newButton}
        />
      )}
      {threatScenarioDialog.key > 0 && (
        <CreateThreatScenarioDialog
          key={`threat-scenario-${threatScenarioDialog.key}`}
          projectId={projectId}
          projectName={projectName}
          open={threatScenarioDialog.open}
          onOpenChange={(open) => setThreatScenarioDialog((prev) => ({ ...prev, open }))}
          returnFocusTo={newButton}
        />
      )}
      {attackPathDialog.key > 0 && (
        <CreateAttackPathDialog
          key={`attack-path-${attackPathDialog.key}`}
          projectId={projectId}
          projectName={projectName}
          open={attackPathDialog.open}
          onOpenChange={(open) => setAttackPathDialog((prev) => ({ ...prev, open }))}
          returnFocusTo={newButton}
        />
      )}
    </>
  )
}
