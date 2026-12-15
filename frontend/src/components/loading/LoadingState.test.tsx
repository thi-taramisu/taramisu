import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { FormSkeleton } from './ContentSkeletons'

it('announces loading once and keeps decorative form placeholders out of keyboard navigation', async () => {
  const user = userEvent.setup()
  const { container } = render(<><button>Before</button><FormSkeleton label="Loading settings…" /><button>After</button></>)
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(screen.getByRole('status', { name: 'Loading settings…' })).toHaveTextContent('Loading settings…')
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  const placeholders = container.querySelectorAll('[data-slot="skeleton"]')
  expect(placeholders.length).toBeGreaterThan(0)
  for (const placeholder of placeholders) expect(placeholder).toHaveAttribute('aria-hidden', 'true')
  expect(within(container).getAllByRole('button')).toHaveLength(2)
  await user.tab()
  expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
})
