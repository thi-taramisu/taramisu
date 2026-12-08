import { StrictMode, useState } from 'react'
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { i18n } from '@/i18n'
import { setTheme } from '@/features/theme/theme'
import { ToastNotifications } from './ToastNotifications'
import { useActionToast } from './useActionToast'

function Action({ onUndo }: { onUndo?: () => void }) {
  const notify = useActionToast()
  return <button onClick={() => notify({
    tone: 'success',
    title: 'Link added',
    description: 'AS-1 Headlamp',
    actions: onUndo ? [{ label: 'Undo', onClick: onUndo }] : undefined,
  })}>Link asset</button>
}

function Session() {
  const [login, setLogin] = useState(0)
  return <><ToastNotifications key={login} /><Action /><button onClick={() => setLogin(login + 1)}>Next login</button></>
}

describe('action notifications', () => {
  it('announces feedback politely without moving focus and supports dismissing it', async () => {
    const user = userEvent.setup()
    render(<StrictMode><ToastNotifications /><Action /></StrictMode>)
    const trigger = screen.getByRole('button', { name: 'Link asset' })
    await user.click(trigger)
    const region = screen.getByRole('region', { name: /^Notifications/ })
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(await within(region).findByText('Link added')).toBeInTheDocument()
    expect(within(region).getByText('AS-1 Headlamp')).toBeInTheDocument()
    expect(trigger).toHaveFocus()
    await user.keyboard('[AltLeft>][KeyT][/AltLeft]')
    expect(within(region).getByRole('list')).toHaveFocus()
    await user.tab()
    expect(within(region).getByRole('listitem')).toHaveFocus()
    await user.tab()
    expect(within(region).getByRole('button', { name: 'Dismiss notification' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(within(region).queryByText('Link added')).not.toBeInTheDocument())
  })

  it('keeps the existing action API and runs an undo once', async () => {
    const user = userEvent.setup()
    const undo = vi.fn<() => void>()
    render(<><ToastNotifications /><Action onUndo={undo} /></>)
    await user.click(screen.getByRole('button', { name: 'Link asset' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(undo).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByText('Link added')).not.toBeInTheDocument())
  })

  it('translates notification controls and follows the current theme', async () => {
    const user = userEvent.setup()
    await i18n.changeLanguage('de')
    render(<><ToastNotifications /><Action /></>)
    await user.click(screen.getByRole('button', { name: 'Link asset' }))
    expect(await screen.findByRole('button', { name: 'Benachrichtigung schließen' })).toBeInTheDocument()
    const region = screen.getByRole('region', { name: /^Benachrichtigungen/ })
    act(() => setTheme('dark'))
    expect(within(region).getByRole('list')).toHaveAttribute('data-sonner-theme', 'dark')
    act(() => setTheme('light'))
    expect(within(region).getByRole('list')).toHaveAttribute('data-sonner-theme', 'light')
  })

  it('discards feedback when the login changes', async () => {
    const user = userEvent.setup()
    render(<Session />)
    await user.click(screen.getByRole('button', { name: 'Link asset' }))
    await screen.findByText('Link added')
    await user.click(screen.getByRole('button', { name: 'Next login' }))
    await waitFor(() => expect(screen.queryByText('Link added')).not.toBeInTheDocument())
    expect(toast.getToasts()).toHaveLength(0)
  })

  it('ignores a late callback after its initiating page unmounts', () => {
    const { result, unmount } = renderHook(() => useActionToast())
    const notify = result.current
    unmount()
    act(() => { notify({ tone: 'success', title: 'Old login data' }) })
    expect(toast.getToasts()).toHaveLength(0)
  })
})
