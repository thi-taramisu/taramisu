import { QueryClient } from '@tanstack/react-query'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, retryTransient } from '@/api/errors'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import { deferred } from '@/test/deferred'
import { notifications } from '@/test/notifications'
import { renderApp } from '@/test/renderApp'

const confirmLabel = 'To confirm, type "Battery Security" in the box below'

/** Renders the project list with a fresh mock project API and waits until the projects are loaded. */
async function renderAt(path: string) {
  renderApp(path)
  await screen.findByRole('button', { name: 'Actions for Battery Security' })
}

/** What a project shows about itself, without its name and description. */
async function facts() {
  const card = (await within(screen.getByRole('main')).findByRole('link', { name: 'Headlamp System' })).closest<HTMLElement>('[data-slot=card]')!
  const row = within(card)
  expect(row.getByRole('button', { name: 'TARA coverage' })).toBeVisible()
  expect(row.getByRole('button', { name: 'Actions for Headlamp System' })).toBeVisible()
  return [row.getByText(/^Gaps:/), row.getByText(/^Risk \d/), row.getByTitle('Threat scenarios without a risk score'),
    row.getByText('Owner'), card.querySelector('time')!].map((element) => element.textContent)
}

function projectOrder() {
  return within(screen.getByRole('main')).getAllByRole('link').map((link) => link.getAttribute('href'))
}

describe('Main Page project management', () => {
  afterEach(() => localStorage.removeItem('taramisu.projects.view'))

  it('waits for projects before showing an empty archive', async () => {
    const projects = createMockProjectApi([])
    const gate = deferred()
    projects.list = async () => { await gate.promise; return [] }
    const { user } = renderApp('/projects', createMockItemApi(), projects)
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(screen.queryByText('No archived projects.')).not.toBeInTheDocument()
    gate.release()
    expect(await screen.findByText('No archived projects.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(screen.getByText('No active projects')).toBeVisible()
  })

  it('shows the same project facts in the list and the grid and remembers the chosen view', async () => {
    const { user } = renderApp('/projects')
    const listFacts = await facts()
    const listOrder = projectOrder()

    await user.click(screen.getByRole('button', { name: 'Grid view' }))
    expect(await facts()).toEqual(listFacts)
    expect(projectOrder()).toEqual(listOrder)
    expect(screen.getByRole('button', { name: 'Not started' })).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Define the first item' }).length).toBeGreaterThan(0)

    cleanup()
    renderApp('/projects')
    expect(await screen.findByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('filters projects and opens the matching grid card', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')
    const main = within(screen.getByRole('main'))
    await user.click(main.getByRole('button', { name: 'Coverage stages' }))
    const legend = screen.getByRole('list', { name: 'TARA coverage' })
    expect(within(legend).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Items', 'Assets', 'Damage scenarios', 'Threat scenarios', 'Attack paths',
    ])
    await user.keyboard('{Escape}')
    await user.click(main.getByRole('button', { name: 'Grid view' }))
    expect(main.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true')
    const filter = main.getByRole('textbox', { name: 'Filter projects…' })
    await user.type(filter, 'xyz')
    await user.click(main.getByRole('button', { name: 'Clear filters' }))
    expect(filter).toHaveValue('')
    await user.type(filter, 'headlamp')
    expect(main.queryByText('Battery Security')).not.toBeInTheDocument()
    await user.click(main.getByRole('link', { name: 'Headlamp System' }))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/^\/projects\/headlamp/))
  })

  it('reverses each sort and keeps unrated projects last', async () => {
    const api = createMockItemApi()
    const sample = (await api.projects.list()).find(project => project.id === 'headlamp')!
    const project = (name: string, updatedAt: string, risk: number | null) => ({
      ...sample, id: name, name, updatedAt, summary: { ...sample.summary!, max_risk: risk },
    })
    const projects = createMockProjectApi([
      project('Beta', '2026-12-01', 2), project('alpha', '2026-12-03', null), project('Gamma', '2026-12-02', 4),
    ])
    const { user } = renderApp('/projects', api, projects)
    const sort = (name: string) => user.click(screen.getByRole('button', { name }))
    await within(screen.getByRole('main')).findByRole('link', { name: 'Beta' })
    expect(projectOrder()).toEqual(['/projects/Gamma', '/projects/Beta', '/projects/alpha'])
    await sort('Max. risk sorted descending')
    expect(projectOrder()).toEqual(['/projects/Beta', '/projects/Gamma', '/projects/alpha'])
    await sort('Updated')
    expect(projectOrder()).toEqual(['/projects/alpha', '/projects/Gamma', '/projects/Beta'])
    await sort('Updated sorted descending')
    expect(projectOrder()).toEqual(['/projects/Beta', '/projects/Gamma', '/projects/alpha'])
    await sort('Project')
    expect(projectOrder()).toEqual(['/projects/alpha', '/projects/Beta', '/projects/Gamma'])
    await sort('Project sorted ascending')
    expect(projectOrder()).toEqual(['/projects/Gamma', '/projects/Beta', '/projects/alpha'])
  })

  it('sorts all projects together and filters the full collection by status', async () => {
    const { user } = renderApp('/projects')
    await within(screen.getByRole('main')).findByRole('link', { name: 'Headlamp System' })
    await user.click(screen.getByRole('button', { name: 'Project' }))
    expect(projectOrder()).toEqual(['/projects/battery-security', '/projects/headlamp', '/projects/vehicle-gateway'])
    await user.click(screen.getByRole('button', { name: 'Not started' }))
    expect(projectOrder()).toEqual(['/projects/battery-security', '/projects/vehicle-gateway'])
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(projectOrder()).toHaveLength(3)
  })

  it('creates the first item from a project in the not-started view', async () => {
    const { user } = renderApp('/projects')
    await user.click(screen.getByRole('button', { name: 'Not started' }))
    const project = await within(screen.getByRole('main')).findByRole('link', { name: 'Battery Security' })
    const path = project.getAttribute('href')
    const row = within(project.closest<HTMLElement>('[data-slot=card]')!)
    await user.click(row.getByRole('button', { name: 'Define the first item' }))
    // The list does not name one project, so the dialog does.
    expect(await screen.findByRole('dialog', { name: 'New item' })).toHaveAccessibleDescription(/in project .+/)
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText(/Name/), 'Gateway controller')
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain(`${path}/items/`))
  })

  it('opens coverage details in place and shows the unrated threat count', async () => {
    const { user } = renderApp('/projects')
    const row = (await within(screen.getByRole('main')).findByRole('link', { name: 'Headlamp System' })).closest('[data-slot=card]')!
    const controls = within(row as HTMLElement)
    expect(controls.getByTitle('Threat scenarios without a risk score')).toHaveTextContent('2')
    await user.click(controls.getByRole('button', { name: 'TARA coverage' }))
    const details = within(screen.getByRole('dialog'))
    expect(details.getByText('Assets linked to damage').nextElementSibling).toHaveTextContent('1/4')
    await user.keyboard('{Escape}')
    expect(screen.getByTestId('location').textContent).toBe('/projects')
  })

  it('creates a project with a generated image', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    await user.click(screen.getByRole('button', { name: 'Create project' }))

    const dialog = screen.getByRole('dialog', { name: 'Create project' })

    expect(dialog).toBeInTheDocument()

    const nameInput = within(dialog).getByRole('textbox', { name: 'Project name' })
    const createButton = within(dialog).getByRole('button', { name: 'Create' })

    expect(createButton).toBeDisabled()

    await user.type(nameInput, 'My New TARA Project')

    expect(createButton).toBeEnabled()

    await user.click(createButton)

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create project' })).not.toBeInTheDocument())
    expect(await notifications().findByText('Project “My New TARA Project” created')).toBeVisible()

    const allProjects = screen.getByRole('heading', { name: 'All projects' }).closest('section')

    expect(allProjects).not.toBeNull()
    const row = (await within(allProjects!).findByText('My New TARA Project')).closest<HTMLElement>('[data-slot=card]')
    expect(within(row!).getByAltText('')).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml[;,]/))
  })

  it('keeps the new project link in both views and separates it from the management menu', async () => {
    const { user, projects } = renderApp('/projects')
    await user.click(await screen.findByRole('button', { name: 'Create project' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('Project name'), 'Battery Security II')
    await user.click(dialog.getByRole('button', { name: 'Create' }))
    await notifications().findByRole('button', { name: 'Open project' })
    toast.dismiss()
    await waitFor(() => expect(notifications().queryByRole('button', { name: 'Open project' })).toBeNull())

    const created = (await projects.list()).find(project => project.name === 'Battery Security II')!
    const main = within(screen.getByRole('main'))
    const link = () => main.getByRole('link', { name: 'Open project – Battery Security II' })
    expect(link()).toHaveAttribute('href', `/projects/${created.id}`)
    expect(screen.getAllByText('Open project')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Grid view' }))
    const card = within(link().closest<HTMLElement>('[data-slot=card]')!)
    expect(card.getByRole('button', { name: 'Define the first item' })).toBeVisible()
    await user.click(card.getByRole('button', { name: 'Actions for Battery Security II' }))
    expect(await screen.findByRole('menuitem', { name: 'Archive project' })).toBeVisible()
    await user.keyboard('{Escape}')
    expect(screen.getByTestId('location').textContent).toBe('/projects')
    link().focus()
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('location').textContent).toBe(`/projects/${created.id}`)
  })

  it('uploads the chosen image after creating the project', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const { user } = renderApp('/projects')
    await screen.findByRole('button', { name: 'Actions for Battery Security' })

    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create project' }))
    await user.type(dialog.getByLabelText('Project name'), 'Image project')
    await user.upload(dialog.getByLabelText('Image'), new File(['a'], 'project.png', { type: 'image/png' }))
    await user.click(dialog.getByRole('button', { name: 'Create' }))

    const allProjects = within(screen.getByRole('heading', { name: 'All projects' }).closest('section')!)
    const card = (await allProjects.findByText('Image project')).closest<HTMLElement>('[data-slot=card]')!
    await waitFor(() => expect(within(card).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))
    vi.restoreAllMocks()
  })

  it('retries loading the project after its image was uploaded, without uploading it again', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const projects = createMockProjectApi()
    const setImage = vi.spyOn(projects, 'setImage')
    // Only the read after the upload fails once.
    vi.spyOn(projects, 'get').mockRejectedValueOnce(new ApiError(503, 'Unavailable'))
    // Like the app, which retries failed queries.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: retryTransient, retryDelay: 0 } } })
    const { user } = renderApp('/projects', createMockItemApi(), projects, {}, queryClient)
    await screen.findByRole('button', { name: 'Actions for Battery Security' })

    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create project' }))
    await user.type(dialog.getByLabelText('Project name'), 'Image project')
    await user.upload(dialog.getByLabelText('Image'), new File(['a'], 'project.png', { type: 'image/png' }))
    await user.click(dialog.getByRole('button', { name: 'Create' }))

    const allProjects = within(screen.getByRole('heading', { name: 'All projects' }).closest('section')!)
    const card = (await allProjects.findByText('Image project')).closest<HTMLElement>('[data-slot=card]')!
    await waitFor(() => expect(within(card).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))
    expect(setImage).toHaveBeenCalledOnce()
    expect(notifications().queryByText(/its image could not be uploaded/)).not.toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('keeps the created project and reports an image that could not be uploaded', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const projects = createMockProjectApi()
    vi.spyOn(projects, 'setImage').mockRejectedValue(new ApiError(413, 'too large'))
    const { user } = renderApp('/projects', createMockItemApi(), projects)
    await screen.findByRole('button', { name: 'Actions for Battery Security' })

    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create project' }))
    await user.type(dialog.getByLabelText('Project name'), 'Image project')
    await user.upload(dialog.getByLabelText('Image'), new File(['a'], 'project.png', { type: 'image/png' }))
    await user.click(dialog.getByRole('button', { name: 'Create' }))

    expect(await notifications().findByText('“Image project” was created, but its image could not be uploaded. You can add it in the project settings.')).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Create project' })).not.toBeInTheDocument()
    expect((await projects.list()).filter((project) => project.name === 'Image project')).toHaveLength(1)
    vi.restoreAllMocks()
  })

  it('keeps the form open after a failed create so the user can retry', async () => {
    const projects = createMockProjectApi()
    const create = projects.create
    projects.create = async () => { throw new ApiError(500, 'Offline') }
    const { user } = renderApp('/projects', createMockItemApi(), projects)
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create project' }))
    await user.type(dialog.getByLabelText('Project name'), 'Retry project')
    await user.click(dialog.getByRole('button', { name: 'Create' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not create the project')
    expect(dialog.getByLabelText('Project name')).toHaveValue('Retry project')

    expect(screen.queryByText('Open project')).not.toBeInTheDocument()

    projects.create = create
    await user.click(dialog.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await notifications().findByText('Project “Retry project” created')).toBeVisible()
    const created = (await projects.list()).find(project => project.name === 'Retry project')!
    await user.click(notifications().getByRole('button', { name: 'Open project' }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/projects/${created.id}`)
  })

  it('adds and removes a project from favorites', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    const favorites = screen
      .getByRole('heading', { name: 'Favorites' })
      .closest('section')

    const allProjects = screen
      .getByRole('heading', { name: 'All projects' })
      .closest('section')

    expect(favorites).not.toBeNull()
    expect(allProjects).not.toBeNull()

    // Vehicle Gateway is not a favorite initially.
    expect(within(favorites!).queryByText('Vehicle Gateway')).not.toBeInTheDocument()

    // Add Vehicle Gateway to favorites.
    await user.click(
      within(allProjects!).getByRole('button', {
        name: 'Add Vehicle Gateway to favorites',
      }),
    )

    expect(await within(favorites!).findByText('Vehicle Gateway')).toBeInTheDocument()

    expect(
      within(allProjects!).getByRole('button', {
        name: 'Remove Vehicle Gateway from favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'true')

    // Remove Vehicle Gateway using its favorite card.
    await user.click(
      within(favorites!).getByRole('button', {
        name: 'Remove Vehicle Gateway from favorites',
      }),
    )

    await waitFor(() => expect(within(favorites!).queryByText('Vehicle Gateway')).not.toBeInTheDocument())

    // The project must still exist under All projects.
    expect(within(allProjects!).getByText('Vehicle Gateway')).toBeInTheDocument()

    expect(
      within(allProjects!).getByRole('button', {
        name: 'Add Vehicle Gateway to favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'false')
  })

  it('deletes a project only after confirmation', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    const favorites = screen
      .getByRole('heading', { name: 'Favorites' })
      .closest('section')!

    const allProjects = screen
      .getByRole('heading', { name: 'All projects' })
      .closest('section')!

    // Battery Security initially exists in both sections.
    expect(within(favorites).getByText('Battery Security')).toBeInTheDocument()
    expect(within(allProjects).getByText('Battery Security')).toBeInTheDocument()

    // Open the actions menu and select Delete project.
    await user.click(
      within(allProjects).getByRole('button', {
        name: 'Actions for Battery Security',
      }),
    )

    await user.click(
      await screen.findByRole('menuitem', { name: 'Delete project' }),
    )

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Delete Battery Security',
    })

    // Cancel after typing must preserve the project.
    await user.click(
      within(dialog).getByRole('button', { name: 'Delete project' }),
    )
    await user.type(
      within(dialog).getByRole('textbox', { name: confirmLabel }),
      'Battery Security',
    )
    await user.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    )

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(within(allProjects).getByText('Battery Security')).toBeInTheDocument()

    // Reopening starts again at the first step with an empty field.
    await user.click(
      within(allProjects).getByRole('button', {
        name: 'Actions for Battery Security',
      }),
    )

    await user.click(
      await screen.findByRole('menuitem', { name: 'Delete project' }),
    )

    const confirmationDialog = await screen.findByRole('alertdialog', {
      name: 'Delete Battery Security',
    })
    expect(within(confirmationDialog).queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(
      within(confirmationDialog).getByRole('button', { name: 'Delete project' }),
    )
    const input = within(confirmationDialog).getByRole('textbox', { name: confirmLabel })
    expect(input).toHaveValue('')

    // Confirm deletion by typing the project name.
    await user.type(input, 'Battery Security')
    await user.click(
      within(confirmationDialog).getByRole('button', {
        name: 'Delete project',
      }),
    )

    // The deleted project must disappear from both sections.
    await waitFor(() => expect(
      within(allProjects).queryByText('Battery Security'),
    ).not.toBeInTheDocument())

    expect(
      within(favorites).queryByText('Battery Security'),
    ).not.toBeInTheDocument()
  })

  it.each([
    ['Escape', false],
    ['Cancel', false],
    ['Escape', true],
    ['Cancel', true],
  ])(
    'returns focus to the same Actions button after %s (confirm step: %s)',
    async (dismissal, confirmStep) => {
      const user = userEvent.setup()
      await renderAt('/projects')

      const opener = screen.getByRole('button', {
        name: 'Actions for Battery Security',
      })
      opener.focus()
      await user.keyboard('{Enter}')
      await user.keyboard('{End}{Enter}')

      const dialog = await screen.findByRole('alertdialog', {
        name: 'Delete Battery Security',
      })
      if (confirmStep) {
        await user.click(
          within(dialog).getByRole('button', { name: 'Delete project' }),
        )
      }
      if (dismissal === 'Escape') {
        await user.keyboard('{Escape}')
      } else {
        await user.click(within(dialog).getByRole('button', { name: dismissal }))
      }

      await waitFor(() => expect(opener).toHaveFocus())
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(opener).toBeInTheDocument()

      // Continue keyboard navigation from the restored position.
      await user.keyboard('{Enter}')
      expect(await screen.findByRole('menuitem', { name: 'Delete project' }))
        .toBeInTheDocument()
      await user.keyboard('{Escape}')
    },
  )

  it('archives and unarchives a project while preserving its favorite status', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    const favorites = screen
      .getByRole('heading', { name: 'Favorites' })
      .closest('section')!

    const allProjects = screen
      .getByRole('heading', { name: 'All projects' })
      .closest('section')!

    // Battery Security is initially active and a favorite.
    expect(within(favorites).getByText('Battery Security')).toBeInTheDocument()
    expect(within(allProjects).getByText('Battery Security')).toBeInTheDocument()

    // Archive Battery Security through its actions menu.
    await user.click(
      within(allProjects).getByRole('button', {
        name: 'Actions for Battery Security',
      }),
    )

    await user.click(
      await screen.findByRole('menuitem', {
        name: 'Archive project',
      }),
    )
    const archiveDialog = await screen.findByRole('alertdialog', { name: 'Archive Battery Security' })
    await user.click(within(archiveDialog).getByRole('button', { name: 'Archive project' }))

    // Archived projects must disappear from the main overview.
    await waitFor(() => expect(
      within(allProjects).queryByText('Battery Security'),
    ).not.toBeInTheDocument())

    expect(
      within(favorites).queryByText('Battery Security'),
    ).not.toBeInTheDocument()

    const sidebar = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    expect(sidebar.getByRole('link', { name: 'Documentation' })).toHaveAttribute('href', '/docs/')
    expect(sidebar.getByRole('link', { name: 'Give feedback' })).toHaveAttribute(
      'href', 'https://github.com/thi-taramisu/taramisu/issues/new/choose',
    )

    // Switch to the archive view.
    await user.click(
      screen.getByRole('button', { name: 'Archive' }),
    )

    const archive = screen
      .getByRole('heading', { name: 'Archive' })
      .closest('section')!

    expect(within(archive).getByText('Battery Security')).toBeInTheDocument()

    // Unarchive Battery Security.
    await user.click(
      within(archive).getByRole('button', {
        name: 'Unarchive Battery Security',
      }),
    )

    await waitFor(() => expect(
      within(archive).queryByText('Battery Security'),
    ).not.toBeInTheDocument())

    // Switch back to Projects.
    await user.click(
      screen.getByRole('button', { name: 'Projects' }),
    )

    const unarchivedProjects = screen
      .getByRole('heading', { name: 'All projects' })
      .closest('section')!

    const unarchivedFavorites = screen
      .getByRole('heading', { name: 'Favorites' })
      .closest('section')!

    expect(
      within(unarchivedProjects).getByText('Battery Security'),
    ).toBeInTheDocument()

    // The favorite status must remain unchanged.
    expect(
      within(unarchivedFavorites).getByText('Battery Security'),
    ).toBeInTheDocument()

    expect(
      within(unarchivedProjects).getByRole('button', {
        name: 'Remove Battery Security from favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('allows archiving and deleting the example project', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    await user.click(screen.getByRole('button', { name: 'Actions for Headlamp System' }))

    expect(await screen.findByRole('menuitem', { name: 'Archive project' })).not.toHaveAttribute('data-disabled')
    expect(screen.getByRole('menuitem', { name: 'Delete project' })).not.toHaveAttribute('data-disabled')
  })

  it('opens the project directly from its row', async () => {
    const { user } = renderApp('/projects')
    const row = await within(screen.getByRole('main')).findByRole('link', { name: 'Headlamp System' })
    await user.click(within(row).getByText('Headlamp System'))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/^\/projects\/headlamp/))
  })

  it.each([401, 500])('offers a retry when the projects request fails with %s and the session is still active', async (status) => {
    const user = userEvent.setup()
    const projects = createMockProjectApi()
    const list = projects.list
    let fail = true
    projects.list = () => (fail ? Promise.reject(new ApiError(status, 'Request failed.')) : list())
    renderApp('/projects', createMockItemApi(), projects)

    expect(await screen.findByRole('alert')).toHaveTextContent('The projects could not be loaded.')

    fail = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('button', { name: 'Actions for Battery Security' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('disables the stars until a favorite is saved', async () => {
    const user = userEvent.setup()
    const projects = createMockProjectApi()
    const setFavorite = projects.setFavorite
    const sent: boolean[] = []
    const request = deferred()
    projects.setFavorite = async (projectId, favorite) => {
      sent.push(favorite)
      await request.promise
      return setFavorite(projectId, favorite)
    }
    renderApp('/projects', createMockItemApi(), projects)

    await screen.findByRole('button', { name: 'Add Vehicle Gateway to favorites' })
    const allProjects = screen.getByRole('heading', { name: 'All projects' }).closest('section')!
    const favorites = screen.getByRole('heading', { name: 'Favorites' }).closest('section')!
    const star = within(allProjects).getByRole('button', { name: 'Add Vehicle Gateway to favorites' })
    await user.click(star)

    // The star shows the new state at once, but a second click must not overtake the first request.
    expect(star).toHaveAttribute('aria-pressed', 'true')
    expect(star).toHaveAttribute('aria-disabled', 'true')
    const card = within(favorites).getByRole('button', { name: 'Remove Vehicle Gateway from favorites' })
    expect(card).toHaveAttribute('aria-disabled', 'true')
    await user.click(star)
    await user.click(card)
    await user.click(within(allProjects).getByRole('button', { name: 'Remove Battery Security from favorites' }))
    request.release()

    await waitFor(() => expect(star).toHaveAttribute('aria-disabled', 'false'))
    expect(sent).toEqual([true])
    expect(star).toHaveAttribute('aria-pressed', 'true')
    expect(await projects.get('vehicle-gateway')).toMatchObject({ favorite: true })

    await user.click(star)
    await waitFor(() => expect(sent).toEqual([true, false]))
    expect(await projects.get('vehicle-gateway')).toMatchObject({ favorite: false })
  })

  it('undoes the star and shows an error when saving a favorite fails', async () => {
    const user = userEvent.setup()
    const projects = createMockProjectApi()
    projects.setFavorite = () => Promise.reject(new ApiError(500, 'Server error.'))
    renderApp('/projects', createMockItemApi(), projects)

    await user.click(await screen.findByRole('button', { name: 'Add Vehicle Gateway to favorites' }))

    expect(await notifications().findByText('Could not change the favorite for “Vehicle Gateway”. Please try again.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add Vehicle Gateway to favorites' }))
      .toHaveAttribute('aria-pressed', 'false')
  })

  it('deletes only once when the confirm button is clicked twice', async () => {
    const user = userEvent.setup()
    const projects = createMockProjectApi()
    const remove = projects.delete
    let calls = 0
    const request = deferred()
    projects.delete = async (projectId) => {
      calls += 1
      await request.promise
      return remove(projectId)
    }
    renderApp('/projects', createMockItemApi(), projects)

    await user.click(await screen.findByRole('button', { name: 'Actions for Battery Security' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete project' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Battery Security' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete project' }))
    await user.type(within(dialog).getByRole('textbox', { name: confirmLabel }), 'Battery Security')
    const confirm = within(dialog).getByRole('button', { name: 'Delete project' })
    await user.click(confirm)
    await user.click(confirm)
    request.release()

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Actions for Battery Security' })).not.toBeInTheDocument())
    expect(calls).toBe(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
