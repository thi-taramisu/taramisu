import { useTranslation } from 'react-i18next'
import { useActionToast } from '@/components/toast/useActionToast'
import type { EntityRef } from '@/api/models/tree'
import { entityTitle } from '../workspace/entities'

type RelationAction = 'linked' | 'unlinked' | 'propertiesUpdated'

/** Feedback for one explicit link action. Create-and-link dialogs report their combined result themselves. */
export function useRelationFeedback() {
  const { t } = useTranslation()
  const notify = useActionToast()
  return (action: RelationAction, element?: EntityRef) => ({
    onSuccess: () => notify({
      tone: 'success',
      title: t(`feedback.${action}`),
      description: element && entityTitle(element),
    }),
    onError: () => notify({ tone: 'error', title: t('ui:saveRelationError'), description: element && entityTitle(element) }),
  })
}
