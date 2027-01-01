import { render, screen } from '@testing-library/react'
import { Component, type ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { appRoutes } from './appRoutes'

class Outside extends Component<{ children: ReactNode }, { message?: string }> {
  state: { message?: string } = {}

  static getDerivedStateFromError(error: Error) {
    return { message: error.message }
  }

  render() {
    return this.state.message ? <p>Reported: {this.state.message}</p> : this.props.children
  }
}

function Broken(): never {
  throw new Error('Render failed')
}

it('passes render errors on instead of showing the error page of the router', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<Outside><RouterProvider router={createMemoryRouter(appRoutes(<Broken />))} /></Outside>)

  expect(await screen.findByText('Reported: Render failed')).toBeVisible()
  expect(screen.queryByText('Unexpected Application Error!')).not.toBeInTheDocument()
})
