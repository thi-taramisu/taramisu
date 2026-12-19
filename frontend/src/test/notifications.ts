import { screen, within } from '@testing-library/react'

/** Scope assertions to action feedback, separate from forms and page errors. */
export const notifications = () => within(screen.getByRole('region', { name: /^Notifications/ }))
