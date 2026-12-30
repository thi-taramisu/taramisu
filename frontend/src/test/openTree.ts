import { fireEvent, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

/** Opens every collapsed branch that the project tree shows right now, e.g. after an element got its first child. */
export function openBranches() {
  let toggle: Element | null
  while ((toggle = document.querySelector('[data-filetree-row] button[aria-expanded="false"]'))) fireEvent.click(toggle)
}

/** Waits for the elements below the project row and opens all their branches, which start collapsed. */
export async function openTree() {
  await waitFor(() => expect(document.querySelector('[data-filetree-row] ~ ul [data-filetree-row]')).toBeInTheDocument())
  openBranches()
}
