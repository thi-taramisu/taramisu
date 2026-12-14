import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { SessionData, type SessionDataOptions } from './api/SessionData'
import { useAuth } from './auth/useAuth'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { AssetDefinitionTab } from './features/assets/AssetDefinitionTab'
import { AssetPage } from './features/assets/AssetPage'
import { AssetRelationsTab } from './features/assets/AssetRelationsTab'
import { AssetRisksTab } from './features/assets/AssetRisksTab'
import { ItemAssetsTab } from './features/assets/ItemAssetsTab'
import { AttackPathDefinitionTab } from './features/attack-paths/AttackPathDefinitionTab'
import { AttackPathPage } from './features/attack-paths/AttackPathPage'
import { AttackPathRatingTab } from './features/attack-paths/AttackPathRatingTab'
import { AttackPathRelationsTab } from './features/attack-paths/AttackPathRelationsTab'
import { DamageScenarioDefinitionTab } from './features/damage-scenarios/DamageScenarioDefinitionTab'
import { DamageScenarioImpactTab } from './features/damage-scenarios/DamageScenarioImpactTab'
import { DamageScenarioPage } from './features/damage-scenarios/DamageScenarioPage'
import { DamageScenarioRelationsTab } from './features/damage-scenarios/DamageScenarioRelationsTab'
import { ItemDefinitionTab } from './features/items/ItemDefinitionTab'
import { ItemPage } from './features/items/ItemPage'
import { ItemRisksTab } from './features/items/ItemRisksTab'
import { GeneralSettings } from './features/project-settings/GeneralSettings'
import { MembersSettings } from './features/project-settings/MembersSettings'
import { AssistantProvider } from './features/assistant/AssistantProvider'
import { SearchProvider } from './features/search/SearchProvider'
import { ThreatScenarioDefinitionTab } from './features/threat-scenarios/ThreatScenarioDefinitionTab'
import { ThreatScenarioPage } from './features/threat-scenarios/ThreatScenarioPage'
import { ThreatScenarioRelationsTab } from './features/threat-scenarios/ThreatScenarioRelationsTab'
import { ThreatScenarioRisksTab } from './features/threat-scenarios/ThreatScenarioRisksTab'
import type { EntityType } from './api/models/tree'
import { ENTITY_TYPES } from './features/workspace/entities'
import { EntityPage } from './features/workspace/EntityPage'
import { AvailableElementsOnly } from './features/workspace/AvailableElementsOnly'
import { Placeholder } from './features/workspace/Placeholder'
import { WorkspaceLayout } from './features/workspace/WorkspaceLayout'
import { RequireSession } from './auth/RequireSession'
import { AuthCallbackPage } from './pages/AuthCallbackPage'
import { ColorSchemesPage } from './pages/ColorSchemesPage'
import { SignedOutPage } from './pages/SignedOutPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProjectListPage } from './pages/ProjectListPage'
import { ProjectSettingsPage } from './pages/ProjectSettingsPage'

// Element types with their own page (data from the API), everything else uses the generic page.
const PAGES: Partial<Record<EntityType, ReactNode>> = {
  items: <ItemPage />,
  assets: <AssetPage />,
  'damage-scenarios': <DamageScenarioPage />,
  'threat-scenarios': <ThreatScenarioPage />,
  'attack-paths': <AttackPathPage />,
}

// Tabs that already have content, everything else renders a placeholder. Tabs built on elements a project does not
// have yet show the placeholder there; risks are the risk values of threat scenarios for the impact ratings of their
// damage scenarios.
const TAB_CONTENT: Partial<Record<`${EntityType}/${string}`, ReactNode>> = {
  'items/': <ItemDefinitionTab />,
  'items/assets': <ItemAssetsTab />,
  'items/risks': <AvailableElementsOnly tab="risks" types={['damage-scenarios', 'threat-scenarios']}><ItemRisksTab /></AvailableElementsOnly>,
  'assets/': <AssetDefinitionTab />,
  'assets/risks': <AvailableElementsOnly tab="risks" types={['damage-scenarios', 'threat-scenarios']}><AssetRisksTab /></AvailableElementsOnly>,
  'assets/relations': (
    <AvailableElementsOnly tab="relations" types={['damage-scenarios', 'threat-scenarios']}><AssetRelationsTab /></AvailableElementsOnly>
  ),
  'damage-scenarios/': <DamageScenarioDefinitionTab />,
  'damage-scenarios/impact': <DamageScenarioImpactTab />,
  'damage-scenarios/relations': <DamageScenarioRelationsTab />,
  'threat-scenarios/': <ThreatScenarioDefinitionTab />,
  'threat-scenarios/risks': <AvailableElementsOnly tab="risks" types={['damage-scenarios']}><ThreatScenarioRisksTab /></AvailableElementsOnly>,
  'threat-scenarios/relations': (
    <AvailableElementsOnly tab="relations" types={['damage-scenarios', 'attack-paths']}><ThreatScenarioRelationsTab /></AvailableElementsOnly>
  ),
  'attack-paths/': <AttackPathDefinitionTab />,
  'attack-paths/rating': <AttackPathRatingTab />,
  'attack-paths/relations': <AttackPathRelationsTab />,
}

// Route concept: docs/internal/frontend-routes.md
export default function App(props: SessionDataOptions) {
  const { t } = useTranslation()
  const { dataSession } = useAuth()
  const { search } = useLocation()
  return (
    <Routes>
      <Route path="/signed-out" element={<SignedOutPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route element={<SessionData key={dataSession} {...props}><AssistantProvider><SearchProvider><Outlet /><Toaster /></SearchProvider></AssistantProvider></SessionData>}>
        <Route path="/design-sheet.html" element={<Navigate to="/design-system/colors" replace />} />
        <Route path="/design-system/colors" element={<ColorSchemesPage />} />
        <Route path="/design-system/colors/:schemeId" element={<ColorSchemesPage />} />
        <Route element={<RequireSession />}>
          <Route path="/" element={<Navigate to={{ pathname: '/projects', search }} replace />} />
          <Route path="/projects" element={<ProjectListPage />} />
          <Route path="/projects/:projectId/settings" element={<ProjectSettingsPage />}>
            <Route index element={<GeneralSettings />} />
            <Route path="members" element={<MembersSettings />} />
          </Route>
          <Route path="/projects/:projectId" element={<WorkspaceLayout />}>
            <Route index element={<Placeholder title={t('ui:selectTreeElement')} />} />
            {(Object.keys(ENTITY_TYPES) as EntityType[]).map((type) => (
              <Route key={type} path={`${type}/:entityId`} element={PAGES[type] ?? <EntityPage type={type} />}>
                {ENTITY_TYPES[type].tabs.map(({ path }) => {
                  const element = TAB_CONTENT[`${type}/${path}`] ?? <Placeholder title={t(`navigation.tabs.${path || 'definition'}`)} />
                  return path ? (
                    <Route key={path} path={path} element={element} />
                  ) : (
                    <Route key="index" index element={element} />
                  )
                })}
              </Route>
            ))}
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
