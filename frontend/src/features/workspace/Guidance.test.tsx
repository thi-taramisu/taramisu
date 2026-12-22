import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n'
import { setupDockedWorkspace } from '@/test/dockedWorkspace'
import { renderApp } from '@/test/renderApp'
import { Guidance } from './Guidance'

const scenario = '/projects/headlamp/damage-scenarios/ds-01'

describe('Guidance tab', () => {
  setupDockedWorkspace()

  it.each([
    ['items/i-01', 'Boundary'],
    ['assets/a-01', 'Identification source'],
    ['threat-scenarios/ts-01', 'Cause of compromise'],
    ['attack-paths/ap-01', 'Analysis approach'],
  ])('opens the focused field from %s', async (route, label) => {
    const { user } = renderApp('/projects/headlamp/' + route)
    await user.click(await screen.findByLabelText(label))
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(within(screen.getByRole('article')).getByRole('heading', { name: label })).toBeVisible()
  })

  it('switches from scope cards to lifecycle phase guidance', async () => {
    const { user } = renderApp('/projects/headlamp/items/i-01')
    await user.click(await screen.findByRole('radio', { name: 'Component WP-10-01' }))
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(screen.getByRole('heading', { name: 'Scope type' })).toBeVisible()
    await user.click(screen.getByLabelText('Lifecycle phase'))
    expect(screen.getByRole('heading', { name: 'Lifecycle phase' })).toBeVisible()
  })

  it('follows the property card and the focused rationale independently', async () => {
    const { user } = renderApp('/projects/headlamp/assets/a-01')
    await user.click(await screen.findByRole('checkbox', { name: /Confidentiality/ }))
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(screen.getByRole('heading', { name: 'Confidentiality (C)' })).toBeVisible()
    await user.click(screen.getByLabelText('Integrity description'))
    expect(screen.getByRole('heading', { name: 'Integrity (I)' })).toBeVisible()
  })

  it('keeps the focused field while reading and resets guidance on navigation', async () => {
    const { user } = renderApp(scenario)
    const harm = await screen.findByRole('textbox', { name: /harm to road user/i })
    const tab = screen.getByRole('tab', { name: 'Guidance' })
    await user.click(tab)
    expect(screen.getByRole('heading', { name: 'Describe the damage scenario' })).toBeVisible()
    await user.click(harm)
    expect(screen.getByText(/pedestrian too late to stop/)).toBeVisible()
    await user.click(tab)
    expect(screen.getByRole('link', { name: 'rate' })).toHaveAttribute('href', '/docs/reference/impact-rating/')
    await user.click(screen.getByRole('link', { name: /^Impact/ }))
    expect(screen.getByRole('heading', { name: 'What the impact rating says' })).toBeVisible()
    const safety = await screen.findByRole('radiogroup', { name: 'Safety' })
    await user.click(within(safety).getByRole('radio', { name: 'Major' }))
    expect(screen.getByText('How badly could people be injured?')).toBeVisible()
  })

  it('uses translated fields and elements before falling back to labeled English', async () => {
    await i18n.changeLanguage('de')
    const { rerender } = render(<Guidance topic="damage-scenario" field="road-user-harm">Empty</Guidance>)
    expect(screen.getByRole('link', { name: 'bewerten' })).toHaveAttribute('href', '/docs/de/reference/impact-rating/')
    expect(screen.getByRole('article')).toHaveAttribute('lang', 'de')
    rerender(<Guidance topic="damage-scenario" field="missing">Empty</Guidance>)
    expect(screen.getByRole('heading', { name: 'Schadensszenario beschreiben' })).toBeVisible()
    rerender(<Guidance topic="impact-rating" field="safety">Empty</Guidance>)
    expect(screen.getByText('Auf Englisch')).toBeVisible()
    expect(screen.getByRole('article')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('How badly could people be injured?')).toBeVisible()
    rerender(<Guidance topic="unknown">Empty</Guidance>)
    expect(screen.getByText('Empty')).toBeVisible()
  })
})
