import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AttackPath } from '../../api/models/attackPath'
import { useCreateAttackPath, useProjectTree } from '../../api/queries/items'
import { CreateElementDialog } from '../workspace/CreateElementDialog'
import type { CreateLinkedElementDialogProps } from '../workspace/CreateLinkedElementDialog'
import { entityPath } from '../workspace/entities'
import { ItemSelectField } from '../workspace/ItemSelectField'
import { usePageContext } from '../workspace/usePageContext'

/** Real paths can be created without a threat link; the tree lists them directly below their item. */
export function CreateBackendAttackPathDialog(props: CreateLinkedElementDialogProps<AttackPath>) {
  const { t } = useTranslation()
  const tree = useProjectTree(props.projectId)
  const items = tree.data ?? []
  const context = usePageContext(items)
  const [chosenItem, setChosenItem] = useState<string>()
  const itemId = props.lockedItemId ?? chosenItem ?? context.itemId
  const [itemError, setItemError] = useState(false)
  const create = useCreateAttackPath(props.projectId)

  return (
    <CreateElementDialog
      {...props}
      title={t('ui:newAttackPath')}
      description={t('ui:attackPathContext', { name: props.projectName })}
      namePlaceholder={t('ui:attackPathNamePlaceholder')}
      hint={t('ui:attackPathApi.treeHint')}
      errorMessage={t('ui:createAttackPathError')}
      onReset={() => { setChosenItem(undefined); setItemError(false) }}
      onCreate={async (title) => {
        if (!items.some((item) => item.id === itemId)) { setItemError(true); return }
        const path = await create.mutateAsync({ title, item_definition_id: itemId, threat_scenario_ids: [] })
        return { name: path.title, path: entityPath(props.projectId, 'attack-paths', path.id) }
      }}
    >
      <ItemSelectField items={items} value={itemId} locked={Boolean(props.lockedItemId)} onChange={(id) => { setChosenItem(id); setItemError(false) }} />
      {(itemError || tree.isError || (tree.isSuccess && !items.length)) && (
        <p role="alert" className="text-sm text-destructive">{t('ui:attackPathApi.itemRequired')}</p>
      )}
    </CreateElementDialog>
  )
}
