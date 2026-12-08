import { notifications } from '@/test/notifications'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderApp } from '@/test/renderApp'

function renderMembers() {
  renderApp('/projects/headlamp/settings/members')
}

function row(email: string) {
  return screen.getByRole('cell', { name: email }).closest('tr')!
}

describe('MembersSettings', () => {
  it('lists the members with role and date added', () => {
    renderMembers()

    expect(screen.getByRole('combobox', { name: 'Role for sam@example.com' })).toHaveDisplayValue('Editor')
    expect(within(row('kim@example.com')).getByText('2026-10-10')).toBeInTheDocument()
  })

  it('adds a member through the dialog', async () => {
    const user = userEvent.setup()
    renderMembers()

    await user.click(screen.getByRole('button', { name: 'Add member' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Email'), 'lee@example.com')
    expect(within(dialog).getByLabelText('Role')).toHaveDisplayValue('Viewer')
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'Reviewer')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Role for lee@example.com' })).toHaveDisplayValue('Reviewer')
    expect(await notifications().findByText('“lee@example.com” added')).toBeInTheDocument()
    expect(notifications().getByText('Example data only. This change lasts until you leave the page.')).toBeInTheDocument()
  })

  it('removes a member only after confirmation', async () => {
    const user = userEvent.setup()
    renderMembers()

    await user.click(screen.getByRole('button', { name: 'Remove kim@example.com' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('kim@example.com loses access to this project.')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('cell', { name: 'kim@example.com' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove kim@example.com' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
    expect(screen.queryByRole('cell', { name: 'kim@example.com' })).not.toBeInTheDocument()
  })

  it('changes the role of a member', async () => {
    const user = userEvent.setup()
    renderMembers()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Role for kim@example.com' }), 'Reviewer')

    expect(screen.getByRole('combobox', { name: 'Role for kim@example.com' })).toHaveDisplayValue('Reviewer')
    expect(screen.getByRole('combobox', { name: 'Role for sam@example.com' })).toHaveDisplayValue('Editor')
  })

  it('keeps the last owner', () => {
    renderMembers()

    expect(screen.getByRole('button', { name: 'Remove alex@example.com' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Role for alex@example.com' })).toBeDisabled()
  })

  it('removes an owner when another owner exists', async () => {
    const user = userEvent.setup()
    renderMembers()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Role for sam@example.com' }), 'Owner')
    await user.click(screen.getByRole('button', { name: 'Remove alex@example.com' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))

    expect(screen.queryByRole('cell', { name: 'alex@example.com' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove sam@example.com' })).toBeDisabled()
  })
})
