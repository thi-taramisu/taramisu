# ADR 0008: Frontend toasts

- Status: Proposed
- Issues: #349, #359
- Related: [ADR 0002](0002-frontend-ui-library.md) (shadcn/ui), [ADR 0004](0004-frontend-internationalization.md) (translations),
  [frontend README](../../../frontend/README.md#structure) (drag and drop in the tree)

## Context

Linking by drag and drop in the tree (#349) should not ask for confirmation on every drop. The change is made right away, and the user
needs a short message about what changed with a way to undo it. The frontend has no such message yet: results are shown inline
(`role="alert"` next to the form) or in a dialog.

What we want:

| # | Requirement |
| --- | ------------- |
| R1 | Shown outside the page layout, without moving content or taking the focus |
| R2 | Announced to screen readers, with an action that can be reached by keyboard |
| R3 | Matches the shadcn components and the light and dark themes |
| R4 | One way to show it, reusable by every feature |
| R5 | Small dependency, MIT or similar |

## Options

1. **Sonner via shadcn** (`npx shadcn add sonner`). shadcn's own toast component is deprecated in favour of it. Toasts are announced in a
   live region, pause while hovered, and `toast.custom` renders our own markup.
2. **Radix Toast** from the existing `radix-ui` package. No new dependency, but stacking, timing and the API around it would be ours to
   build, and shadcn no longer offers a component for it.
3. **Keep dialogs and inline alerts.** No new code, but every drop would need a confirmation, which #349 wants to avoid.

| | R1 | R2 | R3 | R4 | R5 |
| --- | --- | --- | --- | --- | --- |
| 1. Sonner | ✓ | ✓ live region, focusable action | ✓ with our own card | ✓ `toast()` from anywhere | ✓ MIT, one package |
| 2. Radix Toast | ✓ | ✓ | ✓ | ~ API to build ourselves | ✓ already installed |
| 3. Dialogs | ✗ takes the focus | ✓ | ✓ | – | ✓ |

## Decision

We use **Sonner**, added through the shadcn CLI, with our own toast card:

- `src/components/ui/sonner.tsx` is the generated `Toaster`. It takes the theme from `src/features/theme/theme.ts` instead of
  `next-themes`, which the shadcn template uses and the app does not need. `App.tsx` renders it once.
- `src/components/toast/ActionToast.tsx` is the card: a tinted icon for the tone (`success`, `info`, `error`, optionally replaced by a
  feature icon), the title, a muted description and optional action buttons with an icon, right-aligned below
  the text.
- `showToast()` from `src/components/toast/showToast.tsx` is the only way features show a toast. Toasts with actions stay for 8
  seconds, so the action can still be reached after reading.

When to use what:

- **Toast:** the result of an action that already happened and can be undone or needs no reaction, e.g. "Threat Scenario TS-3 linked to
  Damage Scenario DS-1" with **Undo**.
- **Dialog:** before an action that cannot be undone, e.g. deleting an item.
- **Inline alert:** errors that belong to a form or page and stay until they are fixed.

Texts come from the translation catalogs like all UI text (ADR 0004).

## Consequences

- New runtime dependency: `sonner`. Updating `sonner.tsx` means re-running `shadcn add sonner` and keeping the theme change.
- Undo is the feature's own job: it passes the step that reverts the change as the action. A toast that disappears without being used
  keeps the change.
- The `Toaster` is a landmark region (`Notifications`). Tests that count the regions of a page have to look inside `main`. Toasts live
  outside React's tree, so tests dismiss them after each test (`toast.dismiss()`).
- Action feedback across the frontend uses `useActionToast`, which calls `showToast` only while the initiating page and login still exist.
- Form validation, failed saves with retry context, partial saves and page/query failures stay inline.
  Do not announce the same failure twice.
- The notification host survives route navigation and clears notifications when the login changes.
