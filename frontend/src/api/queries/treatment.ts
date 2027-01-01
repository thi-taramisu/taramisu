import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import type { TreatmentDecision, TreatmentDecisionBody } from '../models/threatScenario'
import { refreshAnalyses } from './refreshProject'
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
    // Coverage and Risk Overview of the project page (#494) contain the decisions.
    refreshAnalyses(queryClient, projectId)
    // The risks too: a decision on a risk that was added meanwhile would look as if it had none.
    void queryClient.invalidateQueries({ queryKey: ['projects', projectId, 'threat-scenarios', threatScenarioId, 'risks'] })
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

/**
 * Decides several risks the same way. The backend stores one decision per risk value, so a failure can leave the first ones decided.
 * Returns the stored decisions of a retry that differ from the draft, so they can be shown for editing instead of being overwritten.
 */
export function useDecideRisks(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useSessionMutation({
    mutationFn: async ({ riskValueIds, isRetry, onDecided, ...body }: RisksToDecide) => {
      const stored = isRetry ? await api.threatScenarios.treatmentDecisions(projectId, threatScenarioId) : []
      const differing: TreatmentDecision[] = []
      for (const riskValueId of riskValueIds) {
        const decision = { ...body, risk_value_id: riskValueId }
        // The dialog offers no option twice for a risk, so a stored one with this option comes from the attempt whose response got lost.
        const lost = stored.find((other) => other.risk_value_id === riskValueId && other.treatment_option === body.treatment_option)
        if (!lost) await api.threatScenarios.createTreatmentDecision(projectId, threatScenarioId, decision)
        // The draft or the stored decision may have changed since, also by another reviewer: only an explicit edit may replace it.
        else if (!isSame(lost, decision)) {
          differing.push(lost)
          continue
        }
        onDecided(riskValueId)
      }
      return differing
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
