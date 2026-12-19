// Runs before the application and its styles to avoid a flash of the wrong theme.
// Keep the storage key in sync with src/features/theme/theme.ts.
(() => {
  const authentik = document.currentScript?.hasAttribute('data-authentik')
  function sync() {
    let theme = 'light'
    try {
      if (localStorage.getItem('taramisu.theme') === 'dark') theme = 'dark'
    } catch {
      // Storage can be unavailable; light remains the default.
    }
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.style.colorScheme = theme
    if (authentik) {
      document.documentElement.dataset.themeChoice = theme
      document.documentElement.dataset.theme = theme
      document.documentElement.classList.toggle('pf-theme-dark', theme === 'dark')
    }
  }
  sync()
  if (authentik) {
    window.addEventListener('storage', (event) => {
      if (event.key === null || event.key === 'taramisu.theme') sync()
    })
    window.addEventListener('pageshow', sync)
  }
})()
