import { useSearchParams } from 'react-router-dom'
import { queryOptions, useQueries, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { projectKeys } from './projects'
import { analysisQueue } from './analysisQueue'
import { analysisKey, refreshProject } from './refreshProject'
import { useApi } from '../ApiProvider'
import { linkOnce } from './linkOnce'
import { useSessionMutation } from './session'
import { isNotFound } from '../errors'
import type { Asset, CiaProperty, NewAsset, PatchAssetBody } from '../models/asset'
import type { DamageScenario, DamageScenarioBody, ImpactRatingBody, PatchDamageScenarioBody } from '../models/damageScenario'
import type { ItemDefinitionBody, PatchItemDefinitionBody } from '../models/item'
import type { PatchThreatScenarioBody, ThreatScenarioBody, ThreatTarget } from '../models/threatScenario'
import type { EntityRef, TreeNode } from '../models/tree'
import { unlinkInTree, type TreeUnlink } from '../treeUnlink'

// Everything below a project shares the key prefix, so a change invalidates the tree and the item
// views together.
const keys = {
  project: (projectId: string) => ['projects', projectId] as const,
  itemList: (projectId: string) => ['projects', projectId, 'items'] as const,
  tree: (projectId: string) => ['projects', projectId, 'tree'] as const,
  item: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId] as const,
  children: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'children'] as const,
  unassigned: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'unassigned'] as const,
  assets: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'assets'] as const,
  threatScenarios: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'threat-scenarios'] as const,
  asset: (projectId: string, id: string) => ['projects', projectId, 'assets', id] as const,
  assetRelations: (projectId: string, id: string) => ['projects', projectId, 'assets', id, 'relations'] as const,
  damageScenario: (projectId: string, id: string) => ['projects', projectId, 'damage-scenarios', id] as const,
  impactRatings: (projectId: string, id: string) => ['projects', projectId, 'damage-scenarios', id, 'impact'] as const,
  damageScenarioRelations: (projectId: string, id: string) => ['projects', projectId, 'damage-scenarios', id, 'relations'] as const,
  itemDamageScenarios: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'damage-scenarios'] as const,
  itemAttackPaths: (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'attack-paths'] as const,
  threatScenario: (projectId: string, id: string) => ['projects', projectId, 'threat-scenarios', id] as const,
  threatScenarioRelations: (projectId: string, id: string) => ['projects', projectId, 'threat-scenarios', id, 'relations'] as const,
  analysis: analysisKey,
  threatScenarioRisks: (projectId: string, id: string) => ['projects', projectId, 'threat-scenarios', id, 'risks'] as const,
}

function projectItemsOptions(api: ReturnType<typeof useApi>, projectId: string) {
  return queryOptions({
    queryKey: keys.itemList(projectId),
    queryFn: () => api.items.list(projectId),
  })
}

/** The owning-item picker only needs the item directory, independent of the tree's relations. */
export function useProjectItems(projectId: string) {
  return useQuery(projectItemsOptions(useApi(), projectId))
}

/** Sidebar tree: the items of the project with the elements below them and their unassigned elements. */
export function useProjectTree(projectId: string, { enabled = true } = {}) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useQuery({
    enabled,
    queryKey: keys.tree(projectId),
    queryFn: async (): Promise<TreeNode[]> => {
      // The tree query retries already; retrying here too would multiply the requests.
      const items = await queryClient.fetchQuery({ ...projectItemsOptions(api, projectId), retry: false })
      return Promise.all(
        items.map(async (item) => {
          // One item failing (e.g. deleted meanwhile) must not hide the whole tree.
          const [children, unassigned] = await Promise.all([
            api.content.children(projectId, item.id).catch(() => []),
            // Other failures must not look like "nothing unassigned", which would hide the unlinked elements.
            api.content.unassigned(projectId, item.id).catch((error: unknown) => {
              if (isNotFound(error)) return []
              throw error
            }),
          ])
          return { type: 'items' as const, id: item.id, code: item.display_id || undefined, name: item.name, children, unassigned }
        }),
      )
    },
  })
}

/** The elements below one item. Unlike the tree, a failed request is an error and not an empty list. */
export function useItemChildren(projectId: string, itemId: string, { enabled = true } = {}) {
  const api = useApi()
  return useQuery({
    enabled,
    queryKey: keys.children(projectId, itemId),
    queryFn: () => api.content.children(projectId, itemId),
  })
}

/** The unassigned elements of one item. Unlike the tree, a failed request is an error and not an empty list. */
export function useItemUnassigned(projectId: string, itemId: string, { enabled = true } = {}) {
  const api = useApi()
  return useQuery({
    enabled,
    queryKey: keys.unassigned(projectId, itemId),
    queryFn: () => api.content.unassigned(projectId, itemId),
  })
}

export function useItem(projectId: string, itemId: string, { enabled = true } = {}) {
  const api = useApi()
  return useQuery({ enabled, queryKey: keys.item(projectId, itemId), queryFn: () => api.items.get(projectId, itemId) })
}

export function useItemAssets(projectId: string, itemId: string, { enabled = true } = {}) {
  const api = useApi()
  return useQuery({ enabled, queryKey: keys.assets(projectId, itemId), queryFn: () => api.content.assets(projectId, itemId) })
}

/** Ids of the assets without C / I / A properties in the given items; no damage scenario can be linked to them. */
export function useAssetsWithoutProperties(projectId: string, itemIds: readonly string[], { enabled = true } = {}) {
  const api = useApi()
  return useQueries({
    queries: itemIds.map((itemId) => ({ queryKey: keys.assets(projectId, itemId), queryFn: () => api.content.assets(projectId, itemId), enabled })),
    combine: (results) => new Set(results.flatMap((result) => result.data ?? []).filter((asset) => asset.properties.length === 0).map((asset) => asset.id)),
  })
}

/** Damage or threat scenarios of an item, e.g. the elements a new one can be linked to; shares the cache with the hooks per type. */
export function useItemScenarios(projectId: string, itemId: string, type: 'damage-scenarios' | 'threat-scenarios') {
  const api = useApi()
  const damage = type === 'damage-scenarios'
  return useQuery<EntityRef[]>({
    queryKey: damage ? keys.itemDamageScenarios(projectId, itemId) : keys.threatScenarios(projectId, itemId),
    queryFn: () => (damage ? api.content.damageScenarios(projectId, itemId) : api.content.threatScenarios(projectId, itemId)),
    // No item to ask for, e.g. while the tree loads or in a project without items.
    enabled: Boolean(itemId),
  })
}

export function useItemThreatScenarios(projectId: string, itemId: string) {
  const api = useApi()
  return useQuery({ queryKey: keys.threatScenarios(projectId, itemId), queryFn: () => api.content.threatScenarios(projectId, itemId) })
}

function useInvalidateProject(projectId: string) {
  const queryClient = useQueryClient()
  return () => Promise.all([
    refreshProject(queryClient, projectId),
    queryClient.invalidateQueries({ queryKey: projectKeys.list }),
    queryClient.invalidateQueries({ queryKey: ['search'] }),
  ])
}

function cancelProjectItemReads(queryClient: QueryClient, projectId: string) {
  // The tree awaits the shared item list. Restart both so a new tree load cannot reuse a pre-write response.
  void queryClient.cancelQueries({ queryKey: keys.tree(projectId), exact: true })
  void queryClient.cancelQueries({ queryKey: keys.itemList(projectId), exact: true })
}

function useInvalidateAfterItemWrite(projectId: string) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateProject(projectId)
  return () => {
    cancelProjectItemReads(queryClient, projectId)
    return invalidate()
  }
}

export function useCreateItem(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateAfterItemWrite(projectId)
  return useSessionMutation({ mutationFn: (body: ItemDefinitionBody) => api.items.create(projectId, body), onSuccess: invalidate })
}

export function useUpdateItem(projectId: string, itemId: string) {
  const api = useApi()
  const invalidate = useInvalidateAfterItemWrite(projectId)
  return useSessionMutation({
    mutationFn: ({ body, version }: { body: PatchItemDefinitionBody; version?: number }) =>
      api.items.update(projectId, itemId, body, version),
    onSuccess: invalidate,
  })
}

export function useDeleteItem(projectId: string, itemId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useSessionMutation({
    mutationFn: (version?: number) => api.items.delete(projectId, itemId, version),
    onSuccess: () => {
      cancelProjectItemReads(queryClient, projectId)
      // Refresh the tree and owning-item list. The deleted item's queries would return a 404 while
      // its page is still mounted. If the item page is opened again (browser back), its refetch
      // gets the 404 without retries and shows the not-found state.
      queryClient.setQueryData<TreeNode[]>(keys.tree(projectId), (tree) => tree?.filter((node) => node.id !== itemId))
      void queryClient.invalidateQueries({ queryKey: projectKeys.list })
      void queryClient.invalidateQueries({ queryKey: ['search'] })
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.tree(projectId) }),
        queryClient.invalidateQueries({ queryKey: keys.itemList(projectId), exact: true }),
      ])
    },
  })
}

/**
 * Creates an asset in the given item; the item is part of the call, so one dialog can create in any item. The views
 * are refreshed after a failure too: the backend creates the asset before its properties, so it can exist anyway.
 */
export function useCreateAsset(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: ({ itemId, asset }: { itemId: string; asset: NewAsset }) => api.content.addAsset(projectId, itemId, asset),
    onSettled: invalidate,
  })
}

export function useAsset(projectId: string, assetId: string) {
  const api = useApi()
  return useQuery({ queryKey: keys.asset(projectId, assetId), queryFn: () => api.assets.get(projectId, assetId) })
}

/** Refreshes the views after a failure too: the backend saves the fields and each property separately, so part can be saved. */
export function useUpdateAsset(projectId: string, assetId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: ({ body, seen }: { body: PatchAssetBody; seen?: Asset }) => api.assets.update(projectId, assetId, body, seen),
    onSettled: invalidate,
  })
}

/**
 * Deletes an asset. Its own queries are left out of the refresh: refetching them would end in a 404 while its
 * page is still mounted. If the page is opened again, the refetch shows the not-found state.
 */
export function useDeleteAsset(projectId: string, assetId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useSessionMutation({
    mutationFn: (version?: number) => api.assets.delete(projectId, assetId, version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search'] })
      return refreshProject(queryClient, projectId, keys.asset(projectId, assetId))
    },
  })
}

export function useAssetRelations(projectId: string, assetId: string) {
  const api = useApi()
  return useQuery({ queryKey: keys.assetRelations(projectId, assetId), queryFn: () => api.assets.relations(projectId, assetId) })
}

/** Links a damage scenario with the given properties of the asset or changes them; no properties remove the link. */
export function useSetAssetDamageLink(projectId: string, assetId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: ({ damageScenarioId, properties }: { damageScenarioId: string; properties: CiaProperty[] }) =>
      properties.length > 0
        ? api.damageScenarios.linkAsset(projectId, damageScenarioId, assetId, properties)
        : api.damageScenarios.unlinkAsset(projectId, damageScenarioId, assetId),
    onSuccess: invalidate,
  })
}

/** Prefer the item from the URL/tree/cache over scanning a project's collections. */
function useDamageItemId(projectId: string, id: string) {
  const [params] = useSearchParams()
  const client = useQueryClient()
  const scenario = client.getQueryData<{ item_definition_id: string }>(keys.damageScenario(projectId, id))
  return params.get('itemId') ?? scenario?.item_definition_id
}

export function useDamageScenario(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  return useQuery({
    queryKey: keys.damageScenario(projectId, damageScenarioId),
    queryFn: () => api.damageScenarios.get(projectId, damageScenarioId, itemId),
  })
}

export function useImpactRatings(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  return useQuery({
    queryKey: keys.impactRatings(projectId, damageScenarioId),
    queryFn: () => api.damageScenarios.impactRatings(projectId, damageScenarioId, itemId),
  })
}

export function useDamageScenarioRelations(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  return useQuery({
    queryKey: keys.damageScenarioRelations(projectId, damageScenarioId),
    queryFn: () => api.damageScenarios.relations(projectId, damageScenarioId, itemId),
  })
}

export function useCreateDamageScenario(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({ mutationFn: (body: DamageScenarioBody) => api.damageScenarios.create(projectId, body), onSuccess: invalidate, onError: invalidate })
}

/**
 * Saves the asset links of a damage scenario that was created without them; only missing links are added, so others are kept.
 * Resolves to false if the scenario is gone, as its removal can succeed although the response was lost.
 */
export function useLinkCreatedDamageScenario(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: async ({ scenario, links }: { scenario: DamageScenario; links: DamageScenarioBody['asset_properties'] }) => {
      try {
        for (const assetId of new Set(links.map((link) => link.asset_id))) {
          const properties = links.filter((link) => link.asset_id === assetId).map((link) => link.property)
          await api.damageScenarios.addAssetLinks(projectId, scenario.id, assetId, properties, scenario.item_definition_id)
        }
        return true
      } catch (error) {
        // A missing asset or property fails the same way, so only the scenario itself tells whether it is gone.
        if (!isNotFound(error)) throw error
        const gone = await api.damageScenarios.get(projectId, scenario.id, scenario.item_definition_id).then(() => false, isNotFound)
        if (!gone) throw error
        return false
      }
    },
    onSettled: invalidate,
  })
}

export function useDeleteDamageScenario(projectId: string, damageScenarioId: string, expectedVersion?: number) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  const queryClient = useQueryClient()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: () => api.damageScenarios.delete(projectId, damageScenarioId, expectedVersion, itemId),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: keys.damageScenario(projectId, damageScenarioId) })
      return invalidate()
    },
  })
}

export function useUpdateDamageScenario(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  const storeSaved = useStoreSaved(projectId, keys.damageScenario(projectId, damageScenarioId))
  return useSessionMutation({
    mutationFn: (body: PatchDamageScenarioBody) => api.damageScenarios.update(projectId, damageScenarioId, body, itemId),
    onSuccess: storeSaved,
  })
}

export function useUpdateImpactRatings(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const queryClient = useQueryClient()
  const api = useApi()
  const storeSaved = useStoreSaved(projectId, keys.impactRatings(projectId, damageScenarioId))
  return useSessionMutation({
    mutationFn: (body: ImpactRatingBody[]) => api.damageScenarios.updateImpactRatings(projectId, damageScenarioId, body, itemId),
    onSuccess: storeSaved,
    onError: () => queryClient.invalidateQueries({ queryKey: keys.impactRatings(projectId, damageScenarioId) }),
  })
}

/**
 * Keeps the saved data even if the refetch fails, so the next change does not start from the old data.
 * The refetch runs in the background, so the mutation does not stay pending until the whole project is loaded.
 */
function useStoreSaved(projectId: string, key: QueryKey) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateProject(projectId)
  return (saved: unknown) => {
    queryClient.setQueryData(key, saved)
    void invalidate()
  }
}

/** Links an asset with the given properties or changes them; no properties remove the link. */
export function useSetDamageScenarioAssetLink(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  const storeSaved = useStoreSaved(projectId, keys.damageScenarioRelations(projectId, damageScenarioId))
  return useSessionMutation({
    mutationFn: ({ assetId, properties }: { assetId: string; properties: CiaProperty[] }) =>
      properties.length > 0
        ? api.damageScenarios.linkAsset(projectId, damageScenarioId, assetId, properties, itemId)
        : api.damageScenarios.unlinkAsset(projectId, damageScenarioId, assetId, itemId),
    onSuccess: storeSaved,
  })
}

/**
 * Links or unlinks an element; the service returns the relations, which replace the stored ones. Refreshes the views
 * after a failure too, as the link can be saved although reading the relations failed (`linkOnce`).
 */
function useLinkMutation<Relations>(
  projectId: string,
  key: QueryKey,
  { link, unlink, read, linked: linkedElements }: {
    link: (id: string) => Promise<Relations>
    unlink: (id: string) => Promise<Relations>
    read: () => Promise<Relations>
    /** The elements of the linked type in the relations. */
    linked: (relations: Relations) => EntityRef[]
  },
) {
  const storeSaved = useStoreSaved(projectId, key)
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: ({ id, linked }: { id: string; linked: boolean }) => linked
      ? linkOnce(() => link(id), read, (relations) => linkedElements(relations).some((element) => element.id === id))
      : unlink(id),
    onSuccess: storeSaved,
    onError: invalidate,
  })
}

export function useSetDamageScenarioThreatLink(projectId: string, damageScenarioId: string) {
  const itemId = useDamageItemId(projectId, damageScenarioId)
  const api = useApi()
  return useLinkMutation(
    projectId,
    keys.damageScenarioRelations(projectId, damageScenarioId),
    {
      link: (id) => api.damageScenarios.linkThreatScenario(projectId, damageScenarioId, id, itemId),
      unlink: (id) => api.damageScenarios.unlinkThreatScenario(projectId, damageScenarioId, id, itemId),
      read: () => api.damageScenarios.relations(projectId, damageScenarioId, itemId),
      linked: (relations) => relations.threatScenarios,
    },
  )
}

export function useItemDamageScenarios(projectId: string, itemId: string) {
  const api = useApi()
  return useQuery({ queryKey: keys.itemDamageScenarios(projectId, itemId), queryFn: () => api.content.damageScenarios(projectId, itemId) })
}

export function useItemAttackPaths(projectId: string, itemId: string) {
  const api = useApi()
  return useQuery({ queryKey: keys.itemAttackPaths(projectId, itemId), queryFn: () => api.content.attackPaths(projectId, itemId) })
}

export function useThreatScenario(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useQuery({
    queryKey: keys.threatScenario(projectId, threatScenarioId),
    queryFn: () => api.threatScenarios.get(projectId, threatScenarioId),
  })
}

/** Refreshes the views after a failure too: without its links the new threat scenario is deleted again, which can fail. */
export function useCreateThreatScenario(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: (body: ThreatScenarioBody) => api.threatScenarios.create(projectId, body),
    onSuccess: invalidate,
    onError: invalidate,
  })
}

/** Saves the fields of the Definition tab; the targets are saved on their own, so a failure of one keeps the other. */
export function useUpdateThreatScenario(projectId: string, threatScenarioId: string) {
  const api = useApi()
  const storeSaved = useStoreSaved(projectId, keys.threatScenario(projectId, threatScenarioId))
  return useSessionMutation({
    mutationFn: ({ body, version }: { body: PatchThreatScenarioBody; version?: number }) =>
      api.threatScenarios.update(projectId, threatScenarioId, body, version),
    onSuccess: storeSaved,
  })
}

/**
 * Deletes a threat scenario. Its own queries are left out of the refresh: refetching them would end in a 404 while
 * its page is still mounted. If the page is opened again, the refetch shows the not-found state.
 */
export function useDeleteThreatScenario(projectId: string, threatScenarioId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useSessionMutation({
    mutationFn: (version?: number) => api.threatScenarios.delete(projectId, threatScenarioId, version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search'] })
      return refreshProject(queryClient, projectId, keys.threatScenario(projectId, threatScenarioId))
    },
  })
}

/** Refreshes the views after a failure too: the backend changes the targets link by link, so part can be saved. */
export function useSetThreatTargets(projectId: string, threatScenarioId: string) {
  const api = useApi()
  const storeSaved = useStoreSaved(projectId, keys.threatScenarioRelations(projectId, threatScenarioId))
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: (targets: ThreatTarget[]) => api.threatScenarios.setTargets(projectId, threatScenarioId, targets),
    onSuccess: storeSaved,
    onError: invalidate,
  })
}

export function useThreatScenarioRisks(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useQuery({
    queryKey: keys.threatScenarioRisks(projectId, threatScenarioId),
    queryFn: () => api.threatScenarios.risks(projectId, threatScenarioId),
  })
}

/** Risks of several threat scenarios, e.g. all that reach an asset; shares the cache with the threat scenario's Risks tab. */
export function useThreatScenariosRisks(projectId: string, threatScenarioIds: string[]) {
  const api = useApi()
  return useQueries({
    queries: threatScenarioIds.map((id) => ({
      queryKey: keys.threatScenarioRisks(projectId, id),
      queryFn: () => api.threatScenarios.risks(projectId, id),
    })),
  })
}

/**
 * Everything below the given items, none while they are unknown. One query per item, so an item that fails leaves the
 * others. The items take turns, so the first ones are there early. Saved changes refresh it; otherwise it is kept for a
 * while, as it takes many requests in projects from the backend.
 */
export function useProjectAnalysis(projectId: string, items: readonly { id: string }[] = []) {
  const api = useApi()
  const queue = analysisQueue(useQueryClient())
  const queries = useQueries({
    queries: items.map(({ id }) => ({
      queryKey: keys.analysis(projectId, id),
      // The signal stops the items that still wait once the page is left.
      queryFn: ({ signal }: { signal: AbortSignal }) => queue(() => api.content.analysis(projectId, id), signal),
      staleTime: 30_000,
    })),
  })
  return {
    /** In the order of the items, without those that are loading or failed. */
    items: queries.flatMap((query) => query.data ?? []),
    isPending: queries.some((query) => query.isPending),
    isError: queries.some((query) => query.isError && !query.data),
    isFetching: queries.some((query) => query.isFetching),
    /** Loads the items that failed again. */
    retry: () => { for (const query of queries) if (query.isError) void query.refetch() },
  }
}

/** @param enabled false where the view shows nothing of the relations, so they are not requested */
export function useThreatScenarioRelations(projectId: string, threatScenarioId: string, enabled = true) {
  const api = useApi()
  return useQuery({
    queryKey: keys.threatScenarioRelations(projectId, threatScenarioId),
    queryFn: () => api.threatScenarios.relations(projectId, threatScenarioId),
    enabled,
  })
}

export function useSetThreatDamageLink(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useLinkMutation(
    projectId,
    keys.threatScenarioRelations(projectId, threatScenarioId),
    {
      link: (id) => api.threatScenarios.linkDamageScenario(projectId, threatScenarioId, id),
      unlink: (id) => api.threatScenarios.unlinkDamageScenario(projectId, threatScenarioId, id),
      read: () => api.threatScenarios.relations(projectId, threatScenarioId),
      linked: (relations) => relations.damageScenarios,
    },
  )
}

export function useSetThreatAttackPathLink(projectId: string, threatScenarioId: string) {
  const api = useApi()
  return useLinkMutation(
    projectId,
    keys.threatScenarioRelations(projectId, threatScenarioId),
    {
      link: (id) => api.threatScenarios.linkAttackPath(projectId, threatScenarioId, id),
      unlink: (id) => api.threatScenarios.unlinkAttackPath(projectId, threatScenarioId, id),
      read: () => api.threatScenarios.relations(projectId, threatScenarioId),
      linked: (relations) => relations.attackPaths,
    },
  )
}

export { useAttackPath, useCreateAttackPath, useUpdateAttackPath, useAttackPathRating, useUpdateAttackPathRating, useAttackPathRelations, useSetAttackPathThreatLink } from './attackPaths'

/** A link made by dropping an element in the tree (#349). */
export interface TreeLink {
  type: 'damage-scenarios' | 'threat-scenarios' | 'attack-paths'
  id: string
  /** The item of the element, whose assets give the properties of an asset link. */
  itemId: string
  to: string
}

/** A damage scenario cannot be linked to an asset without C / I / A properties [RQ-15-02]. */
export class AssetWithoutPropertiesError extends Error {}

/**
 * Links an element to a new parent; existing links stay, as elements can have several parents. A damage scenario
 * gets all properties of the asset, as new links on the Relations tab; they are refined there. Resolves with the
 * properties and the step that removes the link again, for the undo of the toast.
 */
export function useLinkInTree(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: async ({ type, id, itemId, to }: TreeLink) => {
      switch (type) {
        case 'damage-scenarios': {
          const properties = (await api.content.assets(projectId, itemId)).find((asset) => asset.id === to)?.properties ?? []
          if (properties.length === 0) throw new AssetWithoutPropertiesError()
          await api.damageScenarios.linkAsset(projectId, id, to, properties)
          return { properties, undo: async () => { await api.damageScenarios.unlinkAsset(projectId, id, to) } }
        }
        case 'threat-scenarios':
          await api.threatScenarios.linkDamageScenario(projectId, id, to)
          return { undo: async () => { await api.threatScenarios.unlinkDamageScenario(projectId, id, to) } }
        case 'attack-paths':
          await api.attackPaths.linkThreatScenario(projectId, id, to)
          return { undo: async () => { await api.attackPaths.unlinkThreatScenario(projectId, id, to) } }
      }
    },
    // Also after a failure, so the tree shows the links as they are stored.
    onSettled: invalidate,
  })
}

/**
 * Removes the link to the parent an element was dragged from, which turns a link made in the tree into a move. Resolves
 * with the step that restores the link with what was removed together with it, see `unlinkInTree`.
 */
export function useUnlinkInTree(projectId: string) {
  const api = useApi()
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({
    mutationFn: (link: TreeUnlink) => unlinkInTree(api, projectId, link),
    onSettled: invalidate,
  })
}

/** Runs the undo step of a link made in the tree and reloads what it changed. */
export function useUndoTreeLink(projectId: string) {
  const invalidate = useInvalidateProject(projectId)
  return useSessionMutation({ mutationFn: (undo: () => Promise<void>) => undo(), onSettled: invalidate })
}
