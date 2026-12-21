import { createAttachments } from '../api/attachments'
import { createMockAttachments } from './mocks/mockAttachments'
import { useMemo, useState } from 'react'
import App from '../App'
import { createApiClient } from '../api/client'
import { createItemApi } from '../api/items'
import { createProjectApi } from '../api/projects'
import { useAuth } from '../auth/useAuth'
import { isExampleProject } from './mocks/data/headlamp'
import { telematicsItem } from './mocks/data/telematics'
import { createMockItemApi } from './mocks/mockItemApi'
import { createExampleProjectApi } from './mocks/mockProjectApi'

/** Fixture routes for interaction tests; all other projects use their HTTP stubs. */
function fixtureService<T extends object>(live: T, fixture: T): T {
  return new Proxy(live, {
    get(target, key, receiver) {
      const actual = Reflect.get(target, key, receiver)
      const sample = Reflect.get(fixture, key)
      if (typeof actual !== 'function' || typeof sample !== 'function') return actual
      return (...args: unknown[]) => typeof args[0] === 'string' && isExampleProject(args[0])
        ? Reflect.apply(sample, fixture, args)
        : Reflect.apply(actual, target, args)
    },
  })
}

function FixtureApp() {
  const { getAccessToken, recoverSession } = useAuth()
  const [fixtures] = useState(() => createMockItemApi(createExampleProjectApi(), [telematicsItem()]))
  const [attachments] = useState(createMockAttachments.bind(null, true))
  const api = useMemo(() => {
    const client = createApiClient({ getToken: getAccessToken })
    const projects = createProjectApi(client)
    const items = createItemApi(client)

    return {
      client,
      attachments: fixtureService(createAttachments(getAccessToken, recoverSession), attachments),
      projects: {
        ...fixtureService(projects, fixtures.projects),
        list: async () => [...await projects.list(), ...await fixtures.projects.list()],
      },
      items: fixtureService(items.items, fixtures.items),
      content: {
        ...fixtureService(items.content, fixtures.content),
        risks: (projectId: string, itemId: string) => isExampleProject(projectId)
          ? fixtures.content.risks(projectId, itemId)
          : Promise.resolve([]),
      },
      assets: fixtureService(items.assets, fixtures.assets),
      damageScenarios: fixtureService(items.damageScenarios, fixtures.damageScenarios),
      threatScenarios: fixtureService(items.threatScenarios, fixtures.threatScenarios),
      attackPaths: fixtureService(items.attackPaths, fixtures.attackPaths),
    }
  }, [getAccessToken, recoverSession, fixtures, attachments])

  return <App api={api} />
}

export default function E2EApp() {
  return sessionStorage.getItem('taramisu.e2e.fixtures') === 'yes' ? <FixtureApp /> : <App />
}
