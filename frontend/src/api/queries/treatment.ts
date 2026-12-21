import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import type { TreatmentDecision, TreatmentDecisionBody } from '../models/threatScenario'
import { useSessionMutation } from './session'

const key = (projectId: string, threatScenarioId: string) => ['projects', projectId, 'threat-scenarios', threatScenarioId, 'treatment-decisions'] as const

export function useTreatmentDecisions(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useQuery({ queryKey: key(projectId, threatScenarioId), queryFn: () => api.threatScenarios.treatmentDecisions(projectId, threatScenarioId) })
}

/** Also after a failure, so a decision that was changed meanwhile is shown in its latest version. */
function useRefresh(projectId: string, threatScenarioId: string) {
  const queryClient = useQueryClient()
  return () => {
    // The analyses of the items, which Coverage and Risk Overview of the project page (#494) are built from, contain the decisions.
    // Not awaited, as they take many requests.
    void queryClient.invalidateQueries({ queryKey: ['projects', projectId, 'items'], predicate: ({ queryKey }) => queryKey[4] === 'analysis' })
    return queryClient.invalidateQueries({ queryKey: key(projectId, threatScenarioId) })
  }
}

function isSame(stored: TreatmentDecision, body: TreatmentDecisionBody) {
  return (stored.decision_rationale ?? null) === (body.decision_rationale ?? null)
    && Boolean(stored.is_cybersecurity_claim) === Boolean(body.is_cybersecurity_claim)
}

interface RisksToDecide extends Omit<TreatmentDecisionBody, 'risk_value_id'> {
  riskValueIds: string[]
  /** Set after a failed attempt: its last decision may be stored although the response got lost. */
  isRetry: boolean
  onDecided: (riskValueId: string) => void
}

/** Decides several risks the same way. The backend stores one decision per risk value, so a failure can leave the first ones decided. */
export function useDecideRisks(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useSessionMutation({
    mutationFn: async ({ riskValueIds, isRetry, onDecided, ...body }: RisksToDecide) => {
      const stored = isRetry ? await api.threatScenarios.treatmentDecisions(projectId, threatScenarioId) : []
      for (const riskValueId of riskValueIds) {
        const decision = { ...body, risk_value_id: riskValueId }
        // The dialog offers no option twice for a risk, so a stored one with this option comes from the attempt whose response got lost.
        const lost = stored.find((other) => other.risk_value_id === riskValueId && other.treatment_option === body.treatment_option)
        if (!lost) await api.threatScenarios.createTreatmentDecision(projectId, threatScenarioId, decision)
        // The rationale may have been edited before trying again: the stored decision takes it instead of a second one.
        else if (!isSame(lost, decision)) await api.threatScenarios.updateTreatmentDecision(projectId, lost, decision)
        onDecided(riskValueId)
      }
    },
    onSettled: useRefresh(projectId, threatScenarioId),
  })
}

export function useUpdateTreatmentDecision(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useSessionMutation({
    mutationFn: ({ decision, body }: { decision: TreatmentDecision; body: TreatmentDecisionBody }) => api.threatScenarios.updateTreatmentDecision(projectId, decision, body),
    onSettled: useRefresh(projectId, threatScenarioId),
  })
}

export function useDeleteTreatmentDecision(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useSessionMutation({
    mutationFn: (decision: TreatmentDecision) => api.threatScenarios.deleteTreatmentDecision(projectId, decision),
    onSettled: useRefresh(projectId, threatScenarioId),
  })
}
