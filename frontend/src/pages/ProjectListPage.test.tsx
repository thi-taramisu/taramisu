import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/errors'
import { createMockItemApi } from '@/api/mocks/mockItemApi'
import { createMockProjectApi } from '@/api/mocks/mockProjectApi'
import { deferred } from '@/test/deferred'
import { renderApp } from '@/test/renderApp'

const confirmLabel = 'To confirm, type "Battery Security" in the box below'

/** Renders the project list with a fresh mock project API and waits until the projects are loaded. */
async function renderAt(path: string) {
  renderApp(path)
  await screen.findByRole('button', { name: 'Actions for Battery Security' })
}

describe('Main Page project management', () => {
  it('filters projects and opens the matching grid card', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')
    const main = within(screen.getByRole('main'))
    await user.click(main.getByRole('button', { name: 'Coverage stages' }))
    const legend = screen.getByRole('list', { name: 'TARA coverage' })
    expect(within(legend).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Items', 'Assets', 'Damage', 'Threats', 'Attack Paths',
    ])
    await user.keyboard('{Escape}')
    await user.click(main.getByRole('button', { name: 'Grid view' }))
    expect(main.getByRole('list', { name: 'Risk distribution' })).toBeVisible()
    const card = main.getByRole('link', { name: 'Open Headlamp System' }).closest<HTMLElement>('[data-slot=card]')!
    expect(within(card).getByText('Risk distribution')).toBeVisible()
    expect(within(card).getByRole('figure', { name: /Not rated: 2/ })).toBeVisible()
    expect(main.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true')
    await user.type(main.getByRole('textbox', { name: 'Filter projects…' }), 'headlamp')
    expect(main.queryByText('Battery Security')).not.toBeInTheDocument()
    await user.click(main.getByRole('link', { name: 'Open Headlamp System' }))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/^\/projects\/headlamp/))
  })

  it('previews three empty projects and expands the rest in the workspace', async () => {
    const projects = createMockProjectApi([])
    for (let i = 1; i <= 5; i++) await projects.create({ name: `Empty project ${i}` })
    const { user } = renderApp('/projects', createMockItemApi(projects))
    const heading = await screen.findByRole('heading', { name: 'Not started · 5' })
    const group = within(heading.parentElement!)
    expect(group.getAllByText('No item yet')).toHaveLength(3)
    await user.click(group.getByRole('button', { name: '+2 more not started' }))
    expect(group.getAllByText('No item yet')).toHaveLength(5)
    await user.click(group.getByRole('button', { name: 'Show fewer' }))
    expect(group.getAllByText('No item yet')).toHaveLength(3)
  })

  it('creates the first item from a project in the not-started group', async () => {
    const { user } = renderApp('/projects')
    const heading = await screen.findByRole('heading', { name: /^Not started ·/ })
    const group = within(heading.parentElement!)
    const project = group.getAllByRole('link')[0]
    const path = project.getAttribute('href')
    const row = within(project.closest<HTMLElement>('[data-slot=card]')!)
    await user.click(row.getByRole('button', { name: 'Define the first item' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText(/Name/), 'Gateway controller')
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toContain(`${path}/items/`))
  })

  it('opens coverage details in place and shows the unrated threat count', async () => {
    const { user } = renderApp('/projects')
    const row = (await screen.findByRole('link', { name: 'Open Headlamp System' })).closest('[data-slot=card]')!
    const controls = within(row as HTMLElement)
    expect(controls.getByTitle('Threat scenarios without a risk score')).toHaveTextContent('2')
    await user.click(controls.getByRole('button', { name: 'TARA coverage' }))
    const details = within(screen.getByRole('dialog'))
    expect(details.getByText('Assets linked to damage').nextElementSibling).toHaveTextContent('1/4')
    await user.keyboard('{Escape}')
    expect(screen.getByTestId('location').textContent).toBe('/projects')
  })

  it('creates a project with a generated image when no file is uploaded', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    await user.click(screen.getByRole('button', { name: 'Create Project' }))

    const dialog = screen.getByRole('dialog', { name: 'Create Project' })

    expect(dialog).toBeInTheDocument()

    const nameInput = within(dialog).getByRole('textbox', { name: 'Project name' })
    const createButton = within(dialog).getByRole('button', { name: 'Create' })

    expect(createButton).toBeDisabled()

    await user.type(nameInput, 'My New TARA Project')

    expect(createButton).toBeEnabled()

    await user.click(createButton)

    expect(screen.queryByRole('dialog', { name: 'Create Project' })).not.toBeInTheDocument()

    const allProjects = screen.getByRole('heading', { name: 'All Projects' }).closest('section')

    expect(allProjects).not.toBeNull()
    const row = (await within(allProjects!).findByText('My New TARA Project')).closest<HTMLElement>('[data-slot=card]')
    expect(within(row!).getByAltText('')).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml[;,]/))
  })

  it('adds and removes a project from favorites', async () => {
    const user = userEvent.setup()
    await renderAt('/projects')

    const favorites = screen
      .getByRole('heading', { name: 'Favorites' })
      .closest('section')

    const allProjects = screen
      .getByRole('heading', { name: 'All Projects' })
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

    // The project must still exist under All Projects.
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
      .getByRole('heading', { name: 'All Projects' })
      .closest('section')!

    // Battery Security initially exists in both sections.
    expect(within(favorites).getByText('Battery Security')).toBeInTheDocument()
    expect(within(allProjects).getByText('Battery Security')).toBeInTheDocument()

    // Open the actions menu and select Delete Project.
    await user.click(
      within(allProjects).getByRole('button', {
        name: 'Actions for Battery Security',
      }),
    )

    await user.click(
      await screen.findByRole('menuitem', { name: 'Delete Project' }),
    )

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Delete Battery Security',
    })

    // Cancel after typing must preserve the project.
    await user.click(
      within(dialog).getByRole('button', { name: 'Delete Project' }),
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
      await screen.findByRole('menuitem', { name: 'Delete Project' }),
    )

    const confirmationDialog = await screen.findByRole('alertdialog', {
      name: 'Delete Battery Security',
    })
    expect(within(confirmationDialog).queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(
      within(confirmationDialog).getByRole('button', { name: 'Delete Project' }),
    )
    const input = within(confirmationDialog).getByRole('textbox', { name: confirmLabel })
    expect(input).toHaveValue('')

    // Confirm deletion by typing the project name.
    await user.type(input, 'Battery Security')
    await user.click(
      within(confirmationDialog).getByRole('button', {
        name: 'Delete Project',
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
          within(dialog).getByRole('button', { name: 'Delete Project' }),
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
      expect(await screen.findByRole('menuitem', { name: 'Delete Project' }))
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
      .getByRole('heading', { name: 'All Projects' })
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
        name: 'Archive Project',
      }),
    )
    const archiveDialog = await screen.findByRole('alertdialog', { name: 'Archive Battery Security' })
    await user.click(within(archiveDialog).getByRole('button', { name: 'Archive Project' }))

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
      .getByRole('heading', { name: 'All Projects' })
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

    expect(await screen.findByRole('menuitem', { name: 'Archive Project' })).not.toHaveAttribute('data-disabled')
    expect(screen.getByRole('menuitem', { name: 'Delete Project' })).not.toHaveAttribute('data-disabled')
  })

  it('opens the project directly from its row', async () => {
    const { user } = renderApp('/projects')
    const row = await screen.findByRole('link', { name: 'Open Headlamp System' })
    await user.click(within(row).getByText('Headlamp System'))
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/^\/projects\/headlamp/))
  })

  it('shows an error with a retry when the projects cannot be loaded', async () => {
    const user = userEvent.setup()
    const projects = createMockProjectApi()
    const list = projects.list
    let fail = true
    projects.list = () => (fail ? Promise.reject(new ApiError(500, 'Server error.')) : list())
    renderApp('/projects', createMockItemApi(), projects)

    expect(await screen.findByRole('alert')).toHaveTextContent('The projects could not be loaded.')

    fail = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('button', { name: 'Actions for Battery Security' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('asks to sign in instead of showing an error when the backend answers 401', async () => {
    const projects = createMockProjectApi()
    projects.list = () => Promise.reject(new ApiError(401, 'Unauthorized.'))
    renderApp('/projects', createMockItemApi(), projects)

    const main = screen.getByRole('main')
    expect(await within(main).findByText('Sign in to see your projects.')).toBeInTheDocument()
    expect(within(main).getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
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
    const allProjects = screen.getByRole('heading', { name: 'All Projects' }).closest('section')!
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

    expect(await screen.findByRole('alert')).toHaveTextContent('The change could not be saved.')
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
    await user.click(await screen.findByRole('menuitem', { name: 'Delete Project' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Battery Security' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete Project' }))
    await user.type(within(dialog).getByRole('textbox', { name: confirmLabel }), 'Battery Security')
    const confirm = within(dialog).getByRole('button', { name: 'Delete Project' })
    await user.click(confirm)
    await user.click(confirm)
    request.release()

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Actions for Battery Security' })).not.toBeInTheDocument())
    expect(calls).toBe(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
