import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { ApiError, retryTransient } from '@/api/errors'
import { projectKeys } from '@/api/queries/projects'
import { mockProjects } from '@/test/mocks/data/projects'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import type { ProjectRole } from '@/api/models/project'
import { deferred } from '@/test/deferred'
import { notifications } from '@/test/notifications'
import { renderApp } from '@/test/renderApp'
import { MAX_IMAGE_SIZE } from '@/lib/imageUpload'

/** Waits for Save, which appears once the project is loaded and known to be editable. */
async function renderGeneral(projects = createMockProjectApi(), projectId = 'headlamp') {
  const rendered = renderApp(`/projects/${projectId}/settings`, createMockItemApi(), projects)
  await screen.findByRole('button', { name: 'Save' })
  return rendered
}

describe('GeneralSettings', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the project name and description', async () => {
    await renderGeneral()

    expect(screen.getByLabelText('Name')).toHaveValue('Headlamp System')
    expect(screen.getByLabelText('Description')).toHaveValue('Headlamp cybersecurity analysis')
  })

  it('opens the settings of a project other than the example', async () => {
    await renderGeneral(createMockProjectApi(), 'battery-security')

    expect(screen.getByLabelText('Name')).toHaveValue('Battery Security')
    const projectLink = within(screen.getByRole('banner')).getByRole('link', { name: 'Battery Security' })
    expect(projectLink).toHaveAttribute('href', '/projects/battery-security')
  })

  it('keeps the project image in the breadcrumb when returning to the workspace', async () => {
    const projects = createMockProjectApi()
    await projects.setImage('headlamp', new File(['a'], 'headlamp.png', { type: 'image/png' }))
    const { user } = await renderGeneral(projects)
    const projectLink = within(screen.getByRole('banner')).getByRole('link', { name: 'Headlamp System' })
    await waitFor(() => expect(within(projectLink).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))

    await user.click(within(projectLink).getByAltText(''))
    await screen.findByRole('navigation', { name: 'Project elements' })
    expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ==')
  })

  it('uploads a new image with Save and shows it in the header', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const projects = createMockProjectApi()
    const setImage = vi.spyOn(projects, 'setImage')
    const update = vi.spyOn(projects, 'update')
    const { user } = await renderGeneral(projects, 'battery-security')

    await user.upload(screen.getByLabelText('Image'), new File(['a'], 'battery.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))
    expect(setImage).toHaveBeenCalledOnce()
    expect(screen.getByAltText('Preview')).toHaveAttribute('src', 'data:image/png;base64,YQ==')
    expect(screen.getByLabelText('Image')).toHaveValue('')

    // The image input was reset, so a second Save does not upload the file again.
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    expect(setImage).toHaveBeenCalledOnce()
  })

  it('removes the saved image with Save', async () => {
    const projects = createMockProjectApi()
    await projects.setImage('battery-security', new File(['a'], 'battery.png', { type: 'image/png' }))
    const removeImage = vi.spyOn(projects, 'removeImage')
    const { user } = await renderGeneral(projects, 'battery-security')

    expect(await screen.findByAltText('Preview')).toHaveAttribute('src', 'data:image/png;base64,YQ==')
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(removeImage).toHaveBeenCalledWith('battery-security'))
    await waitFor(() => expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml/)))
    expect(await projects.get('battery-security')).toMatchObject({ hasImage: false })
  })

  it('keeps the saved name when only the image fails and can save the image again', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const projects = createMockProjectApi()
    const setImage = vi.spyOn(projects, 'setImage').mockRejectedValueOnce(new ApiError(413, 'too large'))
    const { user } = await renderGeneral(projects, 'battery-security')

    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Battery Pack')
    await user.upload(screen.getByLabelText('Image'), new File(['a'], 'battery.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The name and description were saved, but the image was not.')
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Battery Pack' })).toBeInTheDocument()
    expect(screen.getByAltText('Preview')).toHaveAttribute('src', 'blob:image')

    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(setImage).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))
  })

  it('retries loading the project after the image was saved, without uploading it again', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const projects = createMockProjectApi()
    const setImage = vi.spyOn(projects, 'setImage')
    // Like the app, which retries failed queries.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: retryTransient, retryDelay: 0 } } })
    const { user } = renderApp('/projects/battery-security/settings', createMockItemApi(), projects, {}, queryClient)
    await screen.findByRole('button', { name: 'Save' })

    await user.upload(screen.getByLabelText('Image'), new File(['a'], 'battery.png', { type: 'image/png' }))
    const get = vi.spyOn(projects, 'get').mockRejectedValueOnce(new ApiError(503, 'Unavailable'))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))
    expect(get).toHaveBeenCalledTimes(2)
    expect(setImage).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('loads the project again after the image was saved, not a load that started before', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const projects = createMockProjectApi()
    const before = await projects.get('battery-security')
    const { user, queryClient } = await renderGeneral(projects, 'battery-security')
    const update = vi.spyOn(projects, 'update')
    // The mock keeps no versions; like the backend, the saved image raises the version.
    const get = projects.get
    // A background refresh of the project that answers only after the save.
    const running = deferred()
    vi.spyOn(projects, 'get')
      .mockImplementation(async (projectId) => ({ ...await get(projectId), version: (before.version ?? 0) + 1 }))
      .mockImplementationOnce(async () => {
        await running.promise
        return before
      })
    void queryClient.refetchQueries({ queryKey: projectKeys.project('battery-security') })

    await user.upload(screen.getByLabelText('Image'), new File(['a'], 'battery.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ=='))
    running.release()
    await act(async () => { await running.promise })
    expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', 'data:image/png;base64,YQ==')

    // The next Save sends the version from after the image was saved.
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    expect(update).toHaveBeenLastCalledWith('battery-security', expect.anything(), (before.version ?? 0) + 1)
  })

  it('saves a new name and description and shows them in the header', async () => {
    const projects = createMockProjectApi()
    const { user } = await renderGeneral(projects, 'battery-security')

    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Battery Pack')
    await user.clear(screen.getByLabelText('Description'))
    await user.type(screen.getByLabelText('Description'), 'Pack TARA')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await notifications().findByText('Project “Battery Pack” saved')).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByText('Battery Pack')).toBeInTheDocument()
    expect(await projects.get('battery-security')).toMatchObject({ name: 'Battery Pack', description: 'Pack TARA' })

    await user.type(screen.getByLabelText('Name'), ' 2')
    expect(screen.getByLabelText('Name')).toHaveValue('Battery Pack 2')
    expect(notifications().queryByText('Project “Battery Pack 2” saved')).not.toBeInTheDocument()
  })

  it('shows saving while the request runs and an error when it fails', async () => {
    const projects = createMockProjectApi()
    let reject: ((error: unknown) => void) | undefined
    projects.update = () => new Promise((_, fail) => { reject = fail })
    const { user } = await renderGeneral(projects, 'battery-security')

    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()

    act(() => reject?.(new ApiError(403, 'Forbidden.')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only owners can change the project.')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()

    await user.type(screen.getByLabelText('Name'), 'x')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('uses the form version after a background refresh and keeps the draft on conflict', async () => {
    const projects = createMockProjectApi(mockProjects.map((project) => ({ ...project, version: 3 })))
    const update = vi.spyOn(projects, 'update').mockRejectedValue(new ApiError(412, 'stale version'))
    const { user, queryClient } = await renderGeneral(projects, 'battery-security')
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'My draft')
    const latest = { ...await projects.get('battery-security'), name: 'Remote edit', version: 4 }
    act(() => { queryClient.setQueryData(['projects', latest.id, 'details'], latest) })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(update).toHaveBeenCalledWith(latest.id, expect.objectContaining({ name: 'My draft' }), 3)
    expect(await screen.findByRole('alert')).toHaveTextContent('This record has changed.')
    expect(name).toHaveValue('My draft')
  })

  it('saves with the version that archiving and unarchiving returned', async () => {
    const projects = createMockProjectApi(mockProjects.map((project) => ({ ...project, version: 3 })))
    // Like the backend, archiving and unarchiving each raise the version of the project.
    let version = 3
    const { archive, restore } = projects
    projects.archive = async (projectId) => ({ ...await archive(projectId), version: ++version })
    projects.restore = async (projectId) => ({ ...await restore(projectId), version: ++version })
    const update = vi.spyOn(projects, 'update')
    const { user } = await renderGeneral(projects, 'battery-security')
    const lifecycle = screen.getByRole('region', { name: 'Danger zone' })

    await user.click(within(lifecycle).getByRole('button', { name: 'Archive project' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive Battery Security' })
    await user.click(within(dialog).getByRole('button', { name: 'Archive project' }))
    await user.click(await within(lifecycle).findByRole('button', { name: 'Unarchive project' }))
    await within(lifecycle).findByRole('button', { name: 'Archive project' })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await notifications().findByText('Project “Battery Security” saved')).toBeInTheDocument()
    expect(update).toHaveBeenCalledWith('battery-security', expect.objectContaining({ name: 'Battery Security' }), 5)
  })

  it.each<ProjectRole>(['EDITOR', 'REVIEWER', 'VIEWER'])('shows the details read-only and no Save to the role %s', async (role) => {
    // Only owners may change the project settings in the backend.
    const projects = createMockProjectApi(mockProjects.map((project) => (project.id === 'headlamp' ? { ...project, role } : project)))
    renderApp('/projects/headlamp/settings', createMockItemApi(), projects)

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Headlamp System'))
    expect(screen.getByLabelText('Name')).toBeDisabled()
    expect(screen.getByLabelText('Description')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    await expect(projects.update('headlamp', { name: 'Headlamp', description: '' })).rejects.toMatchObject({ status: 403 })
  })

  it.each([401, 500])('offers a retry when the project request fails with %s and the session is still active', async (status) => {
    const projects = createMockProjectApi()
    const get = projects.get
    let fail = true
    projects.get = (projectId) => (fail ? Promise.reject(new ApiError(status, 'Request failed.')) : get(projectId))
    const { user } = renderApp('/projects/headlamp/settings', createMockItemApi(), projects)

    expect(await screen.findByRole('alert')).toHaveTextContent('The project could not be loaded.')
    expect(screen.queryByRole('region', { name: 'Danger zone' })).not.toBeInTheDocument()

    fail = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByLabelText('Name')).toHaveValue('Headlamp System')
    expect(await screen.findByRole('region', { name: 'Danger zone' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows Not found for an unknown project', async () => {
    renderApp('/projects/unknown/settings', createMockItemApi(), createMockProjectApi())

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  it('requires a name that is not only spaces', async () => {
    const user = userEvent.setup()
    await renderGeneral()

    const name = screen.getByLabelText('Name')
    expect(name).toBeRequired()
    await user.clear(name)
    expect(name).toBeInvalid()

    await user.type(name, '   ')
    expect(name).toBeInvalid()

    await user.type(name, 'Battery Security')
    expect(name).toBeValid()
  })

  it('previews and removes an image', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL')
    const user = userEvent.setup()
    await renderGeneral()

    const settings = within(screen.getByRole('main'))
    const generatedImage = settings.getByAltText('').getAttribute('src')
    expect(generatedImage).toMatch(/^data:image\/svg\+xml[;,]/)
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()

    const image = screen.getByLabelText('Image')
    await user.upload(image, new File(['image'], 'headlamp.png', { type: 'image/png' }))
    expect(screen.getByAltText('Preview')).toHaveAttribute('src', 'blob:image')

    expect(settings.queryByAltText('')).not.toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByAltText('')).toHaveAttribute('src', generatedImage)

    await user.click(screen.getByRole('button', { name: 'Remove' }))
    expect(settings.getByAltText('')).toHaveAttribute('src', generatedImage)
    expect(screen.queryByAltText('Preview')).not.toBeInTheDocument()
    expect(image).toHaveValue('')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:image')
  })

  it('only accepts PNG and JPEG images', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    // Without applyAccept, user-event uploads files the picker would hide, like choosing "All files".
    const user = userEvent.setup({ applyAccept: false })
    await renderGeneral()

    const image = screen.getByLabelText('Image')
    expect(image).toHaveAttribute('accept', 'image/png,image/jpeg')

    for (const file of [new File(['notes'], 'notes.txt', { type: 'text/plain' }), new File(['image'], 'headlamp.webp', { type: 'image/webp' })]) {
      await user.upload(image, file)
      expect(screen.getByRole('alert')).toHaveTextContent('Only PNG and JPEG images are supported.')
      expect(screen.queryByAltText('Preview')).not.toBeInTheDocument()
      expect(image).toHaveValue('')
    }

    await user.upload(image, new File(['image'], 'headlamp.jpg', { type: 'image/jpeg' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByAltText('Preview')).toBeInTheDocument()
  })

  it('rejects images larger than the size limit', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image')
    const user = userEvent.setup()
    await renderGeneral()

    const image = screen.getByLabelText('Image')
    const large = new File(['image'], 'large.png', { type: 'image/png' })
    Object.defineProperty(large, 'size', { value: MAX_IMAGE_SIZE + 1 })
    await user.upload(image, large)
    expect(screen.getByRole('alert')).toHaveTextContent('Images can be at most 5 MB.')
    expect(image).toBeInvalid()
    expect(screen.queryByAltText('Preview')).not.toBeInTheDocument()
    expect(image).toHaveValue('')

    const small = new File(['image'], 'small.png', { type: 'image/png' })
    Object.defineProperty(small, 'size', { value: MAX_IMAGE_SIZE })
    await user.upload(image, small)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByAltText('Preview')).toBeInTheDocument()
  })
})
