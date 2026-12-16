import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageSelector } from '@/components/layout/LanguageSelector'
import { renderApp } from '@/test/renderApp'
import { i18n, changeLanguage, getInitialLanguage } from './index'

beforeEach(async () => {
  localStorage.removeItem('taramisu.language')
  await i18n.changeLanguage('en')
})

afterEach(async () => {
  vi.restoreAllMocks()
  localStorage.removeItem('taramisu.language')
  await act(() => i18n.changeLanguage('en'))
})

describe('initial language', () => {
  it.each([
    ['de', ['en-GB'], 'de'],
    ['en', ['de-DE'], 'en'],
    [null, ['fr-FR', 'de-AT', 'en-US'], 'de'],
    ['unsupported', ['en-US', 'de-DE'], 'en'],
    [null, ['fr-FR'], 'en'],
  ])('uses saved %s and browser %j to select %s', (saved, languages, expected) => {
    if (saved) localStorage.setItem('taramisu.language', saved)
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages)
    expect(getInitialLanguage()).toBe(expected)
  })

  it('uses browser preferences when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE'])
    expect(getInitialLanguage()).toBe('de')
  })
})

describe('language selector', () => {
  it('switches both ways, updates the page language and saves the preference', async () => {
    const user = userEvent.setup()
    render(<LanguageSelector />)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de')
    expect(screen.getByRole('combobox', { name: 'Sprache' })).toHaveValue('de')
    expect(document.documentElement.lang).toBe('de')
    expect(localStorage.getItem('taramisu.language')).toBe('de')
    expect(getInitialLanguage()).toBe('de')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Sprache' }), 'en')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('taramisu.language')).toBe('en')
  })

  it('still switches when saving is blocked', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    render(<LanguageSelector />)
    await userEvent.setup().selectOptions(screen.getByRole('combobox'), 'de')
    expect(screen.getByRole('combobox', { name: 'Sprache' })).toHaveValue('de')
    expect(document.documentElement.lang).toBe('de')
  })

  it.each(['/projects', '/projects/headlamp', '/projects/headlamp/settings'])(
    'is available in the header at %s',
    async (path) => {
      const { user } = renderApp(path)
      await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
      expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('en')
    },
  )

  it('ignores unsupported choices', () => {
    changeLanguage('fr')
    expect(i18n.resolvedLanguage).toBe('en')
    expect(localStorage.getItem('taramisu.language')).toBeNull()
  })

  it('translates navigation without changing routes or entity names', async () => {
    const { user } = renderApp('/projects/headlamp/items/i-01/assets')
    expect(await screen.findByRole('link', { name: 'Assets (4)' })).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('navigation', { name: 'Projektelemente' })).toBeInTheDocument()
    expect(screen.getByRole('separator', { name: 'Breite der Seitenleiste ändern' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Assets (4)' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Headlamp system' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Headlamp system einklappen' })).toBeInTheDocument()

    await user.click(within(screen.getByRole('navigation', { name: 'Navigationspfad' })).getByRole('link', { name: 'Headlamp System' }))
    await user.click(screen.getByRole('link', { name: 'Risikoübersicht' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/projects/headlamp/risk-overview')
    expect(screen.getByRole('link', { name: 'Risikoübersicht' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText('Reduzieren')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Schwerwiegend, Mittel: 1 Bedrohungsszenario mit Risiko 4' })).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sprache' }), 'en')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('link', { name: 'Risk Overview' })).toHaveAttribute('aria-current', 'page')
  })
})

it('formats quantities when the language changes while preserving plural selection', async () => {
  await i18n.changeLanguage('en')
  expect(i18n.t('navigation.assetsWithCount', { count: 1234 })).toBe('Assets (1,234)')
  expect(i18n.t('ui:assetCount', { count: 1 })).toBe('1 asset')
  expect(i18n.t('ui:assetCount', { count: 1234 })).toBe('1,234 assets')
  expect(i18n.t('ui:imageSizeError', { size: 1.5 })).toBe('Images can be at most 1.5 MB.')

  await i18n.changeLanguage('de')
  expect(i18n.t('navigation.assetsWithCount', { count: 1234 })).toBe('Assets (1.234)')
  expect(i18n.t('ui:assetCount', { count: 1 })).toBe('1 Asset')
  expect(i18n.t('ui:assetCount', { count: 1234 })).toBe('1.234 Assets')
  expect(i18n.t('ui:imageSizeError', { size: 1.5 })).toBe('Bilder dürfen höchstens 1,5 MB groß sein.')
})

it.each(['en', 'de'])('uses %s throughout the create-project dialog and preserves the entered name', async (language) => {
  await i18n.changeLanguage(language)
  const { user } = renderApp('/projects')
  const de = language === 'de'
  await user.click(screen.getByRole('button', { name: de ? 'Projekt erstellen' : 'Create project' }))
  expect(screen.getByRole('dialog', { name: de ? 'Projekt erstellen' : 'Create project' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: de ? 'Schließen' : 'Close' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: de ? 'Abbrechen' : 'Cancel' })).toBeInTheDocument()
  await user.type(screen.getByLabelText(de ? 'Projektname' : 'Project name'), 'Mein TARA-Projekt')
  await user.click(screen.getByRole('button', { name: de ? /^Erstellen$/ : /^Create$/ }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Mein TARA-Projekt')).toBeInTheDocument()
})

it('switches an existing validation error without changing the form data', async () => {
  const { user } = renderApp('/projects/headlamp/items/i-01')
  const name = await screen.findByLabelText('Name *')
  await user.clear(name)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Name is required.')
  await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de')
  await user.keyboard('{Escape}')
  expect(screen.getByRole('alert')).toHaveTextContent('Bitte einen Namen eingeben.')
  expect(name).toHaveValue('')
  expect((screen.getByLabelText('Systemgrenze *') as HTMLTextAreaElement).value).toContain('Headlamp system')
})

it('updates existing native validation messages when switching languages', async () => {
  const { user } = renderApp('/projects/headlamp/settings')
  await screen.findByRole('button', { name: 'Save' })
  const name = screen.getByLabelText('Name') as HTMLInputElement
  await user.clear(name)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(name.validationMessage).toBe('Please fill out this field.')

  await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de')
  await user.keyboard('{Escape}')
  expect(name.validationMessage).toBe('Bitte fülle dieses Feld aus.')
  expect(name).toHaveValue('')

  await user.type(name, '   ')
  await user.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(name.validationMessage).toBe('Bitte gib einen gültigen Wert ein.')
  await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Sprache' }), 'en')
  await user.keyboard('{Escape}')
  expect(name.validationMessage).toBe('Please enter a valid value.')
  expect(name).toHaveValue('   ')

  await user.type(name, 'New project')
  expect(name.validationMessage).toBe('')
  expect(name).toHaveValue('   New project')
})

it('keeps the threat definition and relations translated when switching with an invalid draft', async () => {
  const { user, api } = renderApp('/projects/headlamp/threat-scenarios/ts-01')
  const name = await screen.findByLabelText('Name *')
  await user.clear(name)
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Name is required.')

  await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de')
  await user.keyboard('{Escape}')
  expect(screen.getByRole('alert')).toHaveTextContent('Bitte einen Namen eingeben.')
  expect(screen.getByRole('navigation', { name: 'Navigationspfad' })).toBeInTheDocument()
  expect(screen.getByLabelText('Ursache der Kompromittierung')).toHaveValue('Spoofing of CAN messages')
  expect(screen.getByRole('checkbox', { name: /· Integrität/ })).toBeChecked()
  await user.type(name, 'Manipulierter Lichtbefehl')
  await user.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText('Bedrohungsszenario „Manipulierter Lichtbefehl“ gespeichert')).toBeInTheDocument()
  expect(await api.threatScenarios.get('headlamp', 'ts-01')).toMatchObject({ title: 'Manipulierter Lichtbefehl' })

  await user.click(screen.getByRole('link', { name: 'Verknüpfungen 3' }))
  expect(await screen.findByRole('region', { name: 'Schadensszenarien' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Angriffspfad hinzufügen' })).toBeInTheDocument()
})

it.each([
  ['en', 'New', ['Item', 'Asset', 'Damage scenario', 'Threat scenario', 'Attack path']],
  ['de', 'Neu', ['Item', 'Asset', 'Schadensszenario', 'Bedrohungsszenario', 'Angriffspfad']],
] as const)('uses consistent glossary labels in the %s new-element menu', async (language, button, labels) => {
  await i18n.changeLanguage(language)
  const { user } = renderApp('/projects/headlamp/items/i-01')
  await screen.findByRole('heading', { name: 'Headlamp system' })
  await user.click(screen.getByRole('button', { name: button }))
  expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual(labels)
})

it('translates the attack potential factors and keeps the selected score', async () => {
  const { user } = renderApp('/projects/headlamp/attack-paths/ap-01/rating')
  expect(await screen.findByRole('radio', { name: '≤6 months 17 points' })).toBeChecked()
  await user.click(await screen.findByRole('button', { name: 'Authenticated User' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de')
  await user.keyboard('{Escape}')
  expect(screen.getByRole('radiogroup', { name: 'Verstrichene Zeit' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: '≤6 Monate 17 Punkte' })).toBeChecked()
  expect(screen.getByText('21 Punkte')).toBeInTheDocument()
})


it.each([
  ['en', 'New', 'Damage scenario', 'Relations', 'Threat scenarios', 'Add threat scenario', 'Create new threat scenario…'],
  ['de', 'Neu', 'Schadensszenario', 'Verknüpfungen', 'Bedrohungsszenarien', 'Bedrohungsszenario hinzufügen', 'Bedrohungsszenario erstellen…'],
] as const)('uses the same domain terms in %s headings, menus and composed relation actions', async (language, newButton, entity, relations, threats, add, create) => {
  await i18n.changeLanguage(language)
  const { user } = renderApp('/projects/headlamp/damage-scenarios/ds-01')
  await screen.findByRole('heading', { name: new RegExp(entity + ' DS-1') })
  await user.click(screen.getByRole('button', { name: newButton }))
  expect(screen.getByRole('menuitem', { name: entity })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('link', { name: new RegExp('^' + relations) }))
  const section = within(await screen.findByRole('region', { name: threats }))
  await user.click(section.getByRole('button', { name: add }))
  const dialog = within(await screen.findByRole('dialog', { name: add }))
  expect(dialog.getByRole('button', { name: create })).toBeInTheDocument()
})
