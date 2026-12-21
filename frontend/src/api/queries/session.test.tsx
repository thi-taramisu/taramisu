import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '@/auth/useAuth'
import { deferred } from '@/test/deferred'
import { SessionData } from '../SessionData'
import { ApiError } from '../errors'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import { useProject, useProjects, useSetFavorite, useUpdateProject } from './projects'

const signedIn: AuthContextValue = {
  ...defaultAuthContext,
  status: 'authenticated',
  user: { sub: 'user-1', name: 'User', email: 'user@test' },
  accessToken: 'token',
}

function Projects({ onClient }: { onClient: (client: QueryClient) => void }) {
  const client = useQueryClient()
  useEffect(() => onClient(client), [client, onClient])
  const { data: projects } = useProjects()
  const { data: battery } = useProject('battery-security')
  const update = useUpdateProject()
  const favorite = useSetFavorite()
  return (
    <>
      <ul>{projects?.map((project) => <li key={project.id}>{project.name}</li>)}</ul>
      <p>{battery?.description}</p>
      <button type="button" onClick={() => update.mutate({ projectId: 'battery-security', name: 'Battery Pack', description: 'Pack TARA' })}>
        Rename
      </button>
      <button type="button" onClick={() => favorite.mutate({ projectId: 'battery-security', favorite: true })}>
        Favorite
      </button>
    </>
  )
}

/**
 * Renders the projects for a session that the test can end, like `signOut({ localOnly: true })` does.
 * `hold` runs inside each request, after the session was checked, so a test can let it finish late.
 */
function renderSession(hold: () => Promise<unknown> = async () => {}, endStatus: 'unauthenticated' | 'signing-out' = 'unauthenticated') {
  const projects = createMockProjectApi()
  let firstClient!: QueryClient
  const onClient = (client: QueryClient) => { firstClient ??= client }
  let session = signedIn
  // Like the backend: without a session every request is refused.
  function withSession<A extends unknown[], R>(call: (...args: A) => Promise<R>) {
    return async (...args: A) => {
      if (session.status !== 'authenticated') throw new ApiError(401, 'Unauthorized.')
      await hold()
      return call(...args)
    }
  }
  projects.list = withSession(projects.list)
  projects.get = withSession(projects.get)
  projects.update = withSession(projects.update)
  projects.setFavorite = withSession(projects.setFavorite)

  function Session() {
    const [auth, setAuth] = useState(signedIn)
    function endSession() {
      session = { ...defaultAuthContext, status: endStatus, dataSession: auth.dataSession + 1 }
      setAuth(session)
    }
    function signIn() {
      session = signedIn
      setAuth(signedIn)
    }
    // Another tab signed out and the next user signed in, while this tab saw neither the sign-out nor a reload.
    function switchUser() {
      session = { ...signedIn, dataSession: auth.dataSession + 1, user: { sub: 'user-2', name: 'Other', email: 'other@test' }, accessToken: 'other' }
      setAuth(session)
    }
    return (
      <AuthContext.Provider value={auth}>
        <button type="button" onClick={endSession}>
          End session
        </button>
        <button type="button" onClick={switchUser}>
          Switch user
        </button>
        <button type="button" onClick={signIn}>
          Sign in
        </button>
        <SessionData key={auth.dataSession} api={{ projects }} retry={false}>
          <Projects onClient={onClient} />
        </SessionData>
      </AuthContext.Provider>
    )
  }
  render(<Session />)
  return {
    projects,
    firstClient,
    click: (name: string) => fireEvent.click(screen.getByRole('button', { name })),
    endSession: () => fireEvent.click(screen.getByRole('button', { name: 'End session' })),
    switchUser: () => fireEvent.click(screen.getByRole('button', { name: 'Switch user' })),
    signIn: () => fireEvent.click(screen.getByRole('button', { name: 'Sign in' })),
  }
}

/** React Query reports results on a timer, so a late result of the old session would show by now. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)))

/** A request that is held once it has passed the session check, until `release` is called. */
function heldRequest() {
  const request = deferred()
  let running = false
  return {
    hold: () => {
      running = true
      return request.promise
    },
    /** Waits until the request runs, so the session ends while it is on its way. */
    running: () => waitFor(() => expect(running).toBe(true)),
    release: request.release,
  }
}

describe('session query cache', () => {
  it.each(['unauthenticated', 'signing-out'] as const)('drops the loaded projects when the session becomes %s', async (status) => {
    const { endSession } = renderSession(undefined, status)
    expect(await screen.findByText('Battery Security')).toBeInTheDocument()

    endSession()

    expect(screen.queryByText('Battery Security')).not.toBeInTheDocument()
  })

  it('loads again what failed while signed out once the browser signs in, in this tab or another', async () => {
    const { endSession, signIn } = renderSession()
    expect(await screen.findByText('Battery Security')).toBeInTheDocument()
    endSession()
    await settle()
    expect(screen.queryByText('Battery Security')).not.toBeInTheDocument()

    signIn()

    expect(await screen.findByText('Battery Security')).toBeInTheDocument()
  })

  it('drops the loaded projects when another user signs in without a sign-out in between', async () => {
    const otherUsersProjects = deferred()
    let switched = false
    const { switchUser } = renderSession(() => (switched ? otherUsersProjects.promise : Promise.resolve()))
    expect(await screen.findByText('Battery Security')).toBeInTheDocument()

    switched = true
    switchUser()

    expect(screen.queryByText('Battery Security')).not.toBeInTheDocument()
  })

  it('does not show projects of a request that was still running when the session ended', async () => {
    const request = deferred()
    let started = false
    const { endSession } = renderSession(() => {
      started = true
      return request.promise
    })
    expect(started).toBe(true)

    endSession()
    request.release()
    await settle()

    expect(screen.queryByText('Battery Security')).not.toBeInTheDocument()
  })
})

describe('useSessionMutation', () => {
  it('does not store a save that finishes after the session ended', async () => {
    let request: ReturnType<typeof heldRequest> | undefined
    const { click, endSession, firstClient } = renderSession(() => request?.hold() ?? Promise.resolve())
    expect(await screen.findByText('Battery Security')).toBeInTheDocument()

    request = heldRequest()
    click('Rename')
    await request.running()
    endSession()
    request.release()
    await settle()

    expect(firstClient.getQueryCache().getAll()).toHaveLength(0)
    expect(screen.queryByText('Battery Pack')).not.toBeInTheDocument()
    expect(screen.queryByText('Pack TARA')).not.toBeInTheDocument()
  })

  it('does not restore the old projects when a change fails after the session ended', async () => {
    let request: ReturnType<typeof heldRequest> | undefined
    const { click, endSession, projects, firstClient } = renderSession(() => request?.hold() ?? Promise.resolve())
    expect(await screen.findByText('Battery Security')).toBeInTheDocument()
    const setFavorite = projects.setFavorite
    projects.setFavorite = async (...args) => {
      await setFavorite(...args)
      throw new ApiError(500, 'Server error.')
    }

    request = heldRequest()
    click('Favorite')
    await request.running()
    endSession()
    request.release()
    await settle()

    expect(firstClient.getQueryCache().getAll()).toHaveLength(0)
    // Undoing the optimistic favorite would write the list of the ended session back.
    expect(screen.queryByText('Battery Security')).not.toBeInTheDocument()
  })

  it('still stores the result while the session lasts', async () => {
    const { click } = renderSession()
    expect(await screen.findByText('Battery Security')).toBeInTheDocument()

    click('Rename')

    expect(await screen.findByText('Battery Pack')).toBeInTheDocument()
    expect(screen.getByText('Pack TARA')).toBeInTheDocument()
  })
})
