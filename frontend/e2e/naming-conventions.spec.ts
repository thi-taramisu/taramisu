import { expect, test } from '@playwright/test'

for (const [language, languageLabel, threats, add, close, menu, entity, createDialog] of [
  ['en', 'Language', 'Threat scenarios', 'Add threat scenario', 'Close', 'New', 'Threat scenario', 'New threat scenario'],
  ['de', 'Language', 'Bedrohungsszenarien', 'Bedrohungsszenario hinzufügen', 'Schließen', 'Neu', 'Bedrohungsszenario', 'Neues Bedrohungsszenario'],
] as const) {
  test(`uses consistent terminology across headings, menus and relation dialogs in ${language}`, async ({ page }, testInfo) => {
    await page.goto('/projects/headlamp/damage-scenarios/ds-01/relations')
    await page.getByRole('combobox', { name: languageLabel, exact: true }).selectOption(language)
    const section = page.getByRole('region', { name: threats, exact: true })
    await section.getByRole('button', { name: add, exact: true }).click()
    await expect(page.getByRole('dialog', { name: add, exact: true })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: close, exact: true }).click()
    await page.getByRole('navigation', { name: language === 'de' ? 'Projektelemente' : 'Project elements' }).getByRole('button', { name: menu, exact: true }).click()
    await page.getByRole('menuitem', { name: entity, exact: true }).click()
    await expect(page.getByRole('dialog', { name: createDialog, exact: true })).toBeVisible()
    // User-entered/seeded names are unchanged when labels are translated.
    await expect(page.getByRole('dialog').getByText(/DS-1 Headlamp turns off while driving at night/)).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`naming-${language}.png`), fullPage: true, animations: 'disabled' })
  })
}
