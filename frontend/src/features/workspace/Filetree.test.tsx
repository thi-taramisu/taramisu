import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Filetree } from './Filetree'
import type { FiletreeDragProps } from './useFiletreeDrag'
import type { TreeNode } from '../../api/models/tree'
import { openBranches } from '../../test/openTree'

const project = '/projects/test-project'
const nodes: TreeNode[] = [
  {
    type: 'items', id: 'i-01', code: 'IT-1', name: 'Headlamp', children: [
      {
        type: 'assets', id: 'a-01', code: 'AS-1', name: 'Long asset name', children: [
          { type: 'damage-scenarios', id: 'ds-01', code: 'DS-1', name: 'Loss of light' },
        ],
      },
      { type: 'assets', id: 'a-02', code: 'AS-2', name: 'Firmware', children: [] },
    ],
  },
]

/** Branches start collapsed; most tests need the whole tree, so it is opened unless `expanded` is false. */
function renderTree(path = project, tree = nodes, { expanded = true } = {}) {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <nav aria-label="Project elements"><Filetree projectId="test-project" projectName="Vehicle lighting" nodes={tree} /></nav>
      <Link to={`${project}/damage-scenarios/ds-01/impact`}>Open impact externally</Link>
      <Link to={`${project}/assets/a-01/risks`}>Open asset risks</Link>
      <Link to={`${project}/assets/a-01/relations`}>Open asset relations</Link>
      <Link to={`${project}/assets/a-01`}>Open asset definition</Link>
      <Link to={`${project}/assets/a-01/?view=graph`}>Open asset graph</Link>
    </MemoryRouter>,
  )
  if (expanded) openBranches()
  return view
}

const withUnassigned: TreeNode[] = [
  {
    ...nodes[0],
    unassigned: [
      { type: 'damage-scenarios', id: 'ds-02', code: 'DS-2', name: 'Unsafe cell operation', children: [
        { type: 'threat-scenarios', id: 'ts-01', code: 'TS-1', name: 'Firmware tampering' },
      ] },
      { type: 'threat-scenarios', id: 'ts-02', code: 'TS-2', name: 'Replayed command' },
      { type: 'attack-paths', id: 'ap-01', code: 'AP-1', name: 'Manipulated firmware' },
    ],
  },
  { type: 'items', id: 'i-02', name: 'Rear lights', children: [], unassigned: [] },
]
const unassignedSection = (item: string) => screen.getByRole('button', { name: new RegExp(`^Unassigned in ${item},`) })

const row = (name: string) => screen.getByRole('link', { name }).closest('[data-filetree-row]')!
const targets = () => Array.from(document.querySelectorAll('[data-drop="target"] a'), (link) => link.textContent)

function renderDraggable(props: FiletreeDragProps) {
  const view = render(
    <MemoryRouter initialEntries={[project]}>
      <Filetree projectId="test-project" projectName="Vehicle lighting" nodes={withUnassigned} {...props} />
    </MemoryRouter>,
  )
  openBranches()
  return view
}

const attackPathPage = (items: TreeNode[]) => (
  <MemoryRouter initialEntries={[`${project}/attack-paths/ap-01`]}>
    <Filetree projectId="test-project" projectName="Vehicle lighting" nodes={items} />
  </MemoryRouter>
)

afterEach(() => vi.unstubAllGlobals())

describe('Filetree', () => {
  it('expands and collapses whole branches from the project and row context menus', async () => {
    const user = userEvent.setup()
    renderTree(project, withUnassigned, { expanded: false })
    expect(screen.queryByRole('link', { name: /Firmware tampering/ })).not.toBeInTheDocument()

    fireEvent.contextMenu(row('Vehicle lighting'))
    await user.click(await screen.findByRole('menuitem', { name: 'Expand all' }))
    expect(screen.getByRole('link', { name: 'TS-1 Firmware tampering' })).toBeVisible()

    screen.getByRole('link', { name: 'IT-1 Headlamp' }).focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    await user.click(await screen.findByRole('menuitem', { name: 'Collapse branch' }))
    expect(screen.getByRole('link', { name: 'Rear lights' })).toBeVisible()
    expect(screen.queryByRole('link', { name: /Firmware tampering/ })).not.toBeInTheDocument()

    fireEvent.contextMenu(row('Vehicle lighting'))
    await user.click(await screen.findByRole('menuitem', { name: 'Expand all' }))
    expect(screen.getByRole('link', { name: 'TS-1 Firmware tampering' })).toBeVisible()
    fireEvent.contextMenu(row('Vehicle lighting'))
    await user.click(await screen.findByRole('menuitem', { name: 'Collapse all' }))
    expect(screen.queryByRole('link', { name: 'Rear lights' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Vehicle lighting' })).toHaveAttribute('aria-current', 'page')
  })

  it('opens the project-wide menu in row gaps and the empty area below the tree', async () => {
    const user = userEvent.setup()
    renderTree(project, withUnassigned, { expanded: false })
    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    const list = tree.querySelector('ul')!
    const background = list.parentElement!

    fireEvent.contextMenu(background)
    await user.click(await screen.findByRole('menuitem', { name: 'Expand all' }))
    const descendant = screen.getByRole('link', { name: 'TS-1 Firmware tampering' })
    expect(descendant).toBeVisible()

    // The space between rows inside a nested list is not part of any row.
    fireEvent.contextMenu(descendant.closest('ul')!)
    await user.click(await screen.findByRole('menuitem', { name: 'Collapse all' }))
    expect(screen.queryByRole('link', { name: /Firmware tampering/ })).not.toBeInTheDocument()

    fireEvent.contextMenu(background)
    await user.click(await screen.findByRole('menuitem', { name: 'Expand all' }))
    fireEvent.contextMenu(row('IT-1 Headlamp'))
    const branchMenu = await screen.findByRole('menu', { name: 'IT-1 Headlamp' })
    expect(screen.getAllByRole('menu')).toEqual([branchMenu])
    expect(within(branchMenu).getByRole('menuitem', { name: 'Collapse branch' })).toBeVisible()
  })

  it('reveals a new element in a section added after collapsing the whole tree', async () => {
    const user = userEvent.setup()
    const { rerender } = render(attackPathPage(nodes))
    fireEvent.contextMenu(row('Vehicle lighting'))
    await user.click(await screen.findByRole('menuitem', { name: 'Collapse all' }))

    rerender(attackPathPage(withUnassigned))
    expect(screen.getByRole('link', { name: 'AP-1 Manipulated firmware' })).toBeVisible()
  })

  it('returns the focus to a row without its own menu', async () => {
    const user = userEvent.setup()
    renderTree()
    const leaf = screen.getByRole('link', { name: 'AS-2 Firmware' })
    leaf.focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(await screen.findByRole('menu', { name: 'Project elements' })).toBeVisible()
    await user.keyboard('{Escape}')
    expect(leaf).toHaveFocus()
  })

  it('shows compact element IDs and keeps them in accessible names', () => {
    const allTypes: TreeNode[] = [{
      type: 'items', id: 'i-10', code: 'IT-10', name: 'Gateway', children: [{
        type: 'assets', id: 'a-12', code: 'AS-12', name: 'CAN bus', children: [{
          type: 'damage-scenarios', id: 'ds-11', code: 'DS-11', name: 'Bus flooding', children: [{
            type: 'threat-scenarios', id: 'ts-14', code: 'TS-14', name: 'Spoofed frames', children: [
              { type: 'attack-paths', id: 'ap-15', code: 'AP-15', name: 'Compromised ECU' },
            ],
          }],
        }],
      }],
    }]
    renderTree(project, allTypes)

    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    const anyCode = /\b[A-Z]{1,2}-\d+\b/
    const codes = within(tree).getAllByText(anyCode)
    expect(codes.map((code) => code.textContent?.trim())).toEqual(['IT-10', 'AS-12', 'DS-11', 'TS-14', 'AP-15'])
    for (const code of codes) {
      expect(code).not.toHaveClass('sr-only')
      expect(code).toHaveClass('shrink-0')
    }
    const links = within(tree).getAllByRole('link')
    expect(links.map((link) => link.title.split(' · ')[0])).toEqual([
      'Project: Vehicle lighting', 'Item: IT-10 Gateway', 'Asset: AS-12 CAN bus', 'Damage scenario: DS-11 Bus flooding', 'Threat scenario: TS-14 Spoofed frames', 'Attack path: AP-15 Compromised ECU',
    ])
    expect(links.at(-1)).toHaveAccessibleDescription('IT-10 Gateway / AS-12 CAN bus / DS-11 Bus flooding / TS-14 Spoofed frames')
    expect(within(tree).getByRole('link', { name: 'AS-12 CAN bus' })).toHaveAttribute('title', 'Asset: AS-12 CAN bus · IT-10 Gateway')
    expect(within(tree).getByRole('button', { name: 'Collapse TS-14 Spoofed frames' })).toBeInTheDocument()
  })

  it('starts with every branch collapsed', () => {
    renderTree(project, withUnassigned, { expanded: false })

    expect(screen.getByRole('button', { name: 'Expand IT-1 Headlamp' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'AS-1 Long asset name' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'DS-2 Unsafe cell operation' })).not.toBeInTheDocument()
  })

  it('opens the path to the open element on the first render and keeps other branches collapsed', () => {
    const second: TreeNode = { type: 'items', id: 'i-02', code: 'IT-2', name: 'Tail light', children: [{ type: 'assets', id: 'a-03', code: 'AS-3', name: 'Driver', children: [] }] }
    renderTree(`${project}/damage-scenarios/ds-01`, [nodes[0], second], { expanded: false })

    expect(screen.getByRole('link', { name: 'DS-1 Loss of light' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Collapse IT-1 Headlamp' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Collapse AS-1 Long asset name' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Expand IT-2 Tail light' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'AS-3 Driver' })).not.toBeInTheDocument()
  })

  describe('with a scenario linked under two assets', () => {
    const damage: TreeNode = { type: 'damage-scenarios', id: 'ds-01', code: 'DS-1', name: 'Loss of light' }
    const sharedTree: TreeNode[] = [{ ...nodes[0], children: [
      { type: 'assets', id: 'a-01', code: 'AS-1', name: 'Command', children: [damage] },
      { type: 'assets', id: 'a-02', code: 'AS-2', name: 'Firmware', children: [damage] },
    ] }]
    const below = (asset: string) => `${project}/damage-scenarios/ds-01?hierarchy=${encodeURIComponent(JSON.stringify([['items', 'i-01'], ['assets', asset], ['damage-scenarios', 'ds-01']]))}`

    it.each([
      ['the selected path', below('a-02'), 'AS-2 Firmware', 'AS-1 Command'],
      ['the first path without a selection', `${project}/damage-scenarios/ds-01`, 'AS-1 Command', 'AS-2 Firmware'],
    ])('opens only %s on the first render', (_, path, open, closed) => {
      renderTree(path, sharedTree, { expanded: false })

      expect(screen.getByRole('button', { name: `Collapse ${open}` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Expand ${closed}` })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'DS-1 Loss of light' })).toHaveAttribute('aria-current', 'page')
    })

    it('uses the same visible code at both occurrences without merging their paths', () => {
      renderTree(project, sharedTree)

      const links = screen.getAllByRole('link', { name: 'DS-1 Loss of light' })
      expect(links).toHaveLength(2)
      for (const link of links) expect(within(link).getByText('DS-1')).not.toHaveClass('sr-only')
      expect(links[0]).not.toHaveAttribute('href', links[1].getAttribute('href'))
    })

    it('opens only the selected path when navigating to it', async () => {
      const user = userEvent.setup()
      render(
        <MemoryRouter initialEntries={[project]}>
          <Filetree projectId="test-project" projectName="Vehicle lighting" nodes={sharedTree} />
          <Link to={below('a-02')}>Open below AS-2</Link>
        </MemoryRouter>,
      )
      await user.click(screen.getByRole('link', { name: 'Open below AS-2' }))

      expect(screen.getByRole('button', { name: 'Collapse AS-2 Firmware' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Expand AS-1 Command' })).toBeInTheDocument()
    })
  })

  it('opens the "Unassigned" section on the first render when its element is open', () => {
    renderTree(`${project}/attack-paths/ap-01`, withUnassigned, { expanded: false })

    expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'AP-1 Manipulated firmware' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps elements with the same name distinguishable for assistive technology', () => {
    const twins: TreeNode[] = [
      { type: 'damage-scenarios', id: 'ds-01', code: 'DS-1', name: 'Loss of light', children: [{ type: 'threat-scenarios', id: 'ts-01', code: 'TS-1', name: 'Spoofing' }] },
      { type: 'damage-scenarios', id: 'ds-02', code: 'DS-2', name: 'Loss of light', children: [{ type: 'threat-scenarios', id: 'ts-02', code: 'TS-2', name: 'Spoofing' }] },
    ]
    renderTree(project, twins)

    expect(screen.getByRole('link', { name: 'DS-1 Loss of light' })).toHaveAttribute('href', `${project}/damage-scenarios/ds-01`)
    expect(screen.getByRole('link', { name: 'DS-2 Loss of light' })).toHaveAttribute('href', `${project}/damage-scenarios/ds-02`)
    expect(screen.getByRole('button', { name: 'Collapse DS-1 Loss of light' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Collapse DS-2 Loss of light' })).toBeInTheDocument()
  })

  it('starts with the project open and its items collapsed on the project page', () => {
    renderTree(project, undefined, { expanded: false })

    expect(screen.getByRole('button', { name: 'Collapse Vehicle lighting' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'IT-1 Headlamp' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expand IT-1 Headlamp' })).toBeInTheDocument()
  })

  it('nests the items below the project and reveals them when one of their elements is opened', async () => {
    const user = userEvent.setup()
    renderTree(`${project}/risk-overview`)
    const link = screen.getByRole('link', { name: 'Vehicle lighting' })
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(within(link.closest('li')!).getByRole('link', { name: 'IT-1 Headlamp' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Collapse Vehicle lighting' }))
    expect(screen.queryByRole('link', { name: 'IT-1 Headlamp' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Open impact externally' }))
    expect(screen.getByRole('link', { name: 'DS-1 Loss of light' })).toHaveAttribute('aria-current', 'page')
    expect(link).not.toHaveAttribute('aria-current')
  })

  it('uses the supplied project and keeps the active entity on its tabs and in graph view', async () => {
    const user = userEvent.setup()
    renderTree(`${project}/assets/a-01/risks?view=graph&filter=open`)

    const asset = screen.getByRole('link', { name: 'AS-1 Long asset name' })
    expect(asset).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'IT-1 Headlamp' })).not.toHaveAttribute('aria-current')
    const damage = screen.getByRole('link', { name: 'DS-1 Loss of light' })
    expect(damage).toHaveAttribute('href', `${project}/damage-scenarios/ds-01?view=graph&filter=open&itemId=i-01`)

    await user.click(damage)
    expect(damage).toHaveAttribute('aria-current', 'page')
    expect(asset).not.toHaveAttribute('aria-current')
  })

  it('toggles branches with the keyboard and retains nested expansion choices', async () => {
    const user = userEvent.setup()
    renderTree()

    // The toggle and the link of the project come first.
    await user.tab()
    await user.tab()
    await user.tab()
    const initialToggle = screen.getByRole('button', { name: 'Collapse IT-1 Headlamp' })
    const content = document.getElementById(initialToggle.getAttribute('aria-controls')!)
    expect(initialToggle).toHaveFocus()
    await user.keyboard(' ')
    const rootToggle = screen.getByRole('button', { name: 'Expand IT-1 Headlamp' })
    expect(rootToggle).toHaveAttribute('aria-expanded', 'false')
    expect(content).not.toBeVisible()
    expect(screen.queryByRole('link', { name: 'AS-1 Long asset name' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'IT-1 Headlamp' })).not.toHaveAttribute('aria-current')

    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('button', { name: 'Collapse AS-1 Long asset name' }))
    await user.click(screen.getByRole('button', { name: 'Collapse IT-1 Headlamp' }))
    await user.click(screen.getByRole('button', { name: 'Expand IT-1 Headlamp' }))
    expect(screen.getByRole('button', { name: 'Expand AS-1 Long asset name' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'DS-1 Loss of light' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'AS-2 Firmware' })).toBeVisible()
  })

  it('moves between visible entries with arrows, Home and End', async () => {
    const user = userEvent.setup()
    renderTree()
    const root = screen.getByRole('link', { name: 'IT-1 Headlamp' })
    root.focus()

    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('link', { name: 'AS-1 Long asset name' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('button', { name: 'Expand AS-1 Long asset name' })).toBeInTheDocument()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: 'AS-2 Firmware' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(root).toHaveFocus()
    await user.keyboard('{End}')
    expect(screen.getByRole('link', { name: 'AS-2 Firmware' })).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('link', { name: 'AS-1 Long asset name' })).toHaveFocus()
    await user.keyboard('{Home}')
    expect(screen.getByRole('link', { name: 'Vehicle lighting' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.queryByRole('link', { name: 'IT-1 Headlamp' })).not.toBeInTheDocument()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(screen.getByRole('link', { name: 'IT-1 Headlamp' })).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('link', { name: 'AS-1 Long asset name' })).toHaveFocus()
  })

  it('reveals ancestors when another link opens a hidden descendant', async () => {
    const user = userEvent.setup()
    renderTree(`${project}/assets/a-01`)
    await user.click(screen.getByRole('button', { name: 'Collapse IT-1 Headlamp' }))
    await user.click(screen.getByRole('link', { name: 'Open impact externally' }))

    expect(screen.getByRole('link', { name: 'DS-1 Loss of light' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Collapse IT-1 Headlamp' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('preserves a manual collapse when switching tabs or graph view on the same entity', async () => {
    const user = userEvent.setup()
    renderTree(`${project}/assets/a-01`)
    await user.click(screen.getByRole('button', { name: 'Collapse IT-1 Headlamp' }))

    for (const name of ['Open asset risks', 'Open asset relations', 'Open asset definition', 'Open asset graph']) {
      await user.click(screen.getByRole('link', { name }))
      expect(screen.getByRole('button', { name: 'Expand IT-1 Headlamp' })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('link', { name: 'AS-1 Long asset name' })).not.toBeInTheDocument()
    }

    await user.click(screen.getByRole('link', { name: 'Open impact externally' }))
    expect(screen.getByRole('link', { name: 'DS-1 Loss of light' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps shared entities independently expandable under different parents', async () => {
    const user = userEvent.setup()
    const tree: TreeNode[] = [nodes[0], { ...nodes[0], id: 'i-02', code: 'IT-2', name: 'Second item' }]
    renderTree(project, tree)
    const occurrences = screen.getAllByRole('button', { name: 'Collapse AS-1 Long asset name' })
    await user.click(occurrences[0])

    expect(screen.getAllByRole('link', { name: 'DS-1 Loss of light' })).toHaveLength(1)
    expect(occurrences[1]).toHaveAttribute('aria-expanded', 'true')
  })

  describe('Unassigned', () => {
    it('lists the unassigned elements of each item by type and counts them', () => {
      renderTree(project, withUnassigned)

      expect(unassignedSection('IT-1 Headlamp')).toHaveAccessibleName('Unassigned in IT-1 Headlamp, 3 elements')
      expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'true')
      const damage = within(screen.getByRole('list', { name: 'Damage scenarios in IT-1 Headlamp' }))
      expect(damage.getByRole('link', { name: 'DS-2 Unsafe cell operation' })).toHaveAttribute('href', `${project}/damage-scenarios/ds-02?itemId=i-01`)
      // Linked to the unassigned damage scenario, so it is shown below it and not on its own.
      expect(damage.getByRole('link', { name: 'TS-1 Firmware tampering' })).toBeInTheDocument()
      expect(within(screen.getByRole('list', { name: 'Threat scenarios in IT-1 Headlamp' })).getAllByRole('link').map((link) => link.textContent)).toEqual(['TS-2 Replayed command'])
      expect(within(screen.getByRole('list', { name: 'Attack paths in IT-1 Headlamp' })).getByRole('link', { name: 'AP-1 Manipulated firmware' })).toBeInTheDocument()
    })

    it('shows no section for items whose elements are all linked', () => {
      renderTree(project, withUnassigned)

      expect(screen.getAllByRole('button', { name: /^Unassigned in/ })).toHaveLength(1)
      expect(screen.queryByRole('button', { name: /^Unassigned in Rear lights/ })).not.toBeInTheDocument()
      // Nothing else is below the item, so it has nothing to expand either.
      expect(screen.queryByRole('button', { name: /Rear lights$/ })).not.toBeInTheDocument()
    })

    it('collapses the section and reveals it when one of its elements is opened', async () => {
      const user = userEvent.setup()
      render(
        <MemoryRouter initialEntries={[project]}>
          <Filetree projectId="test-project" projectName="Vehicle lighting" nodes={withUnassigned} />
          <Link to={`${project}/attack-paths/ap-01/rating`}>Open attack path</Link>
        </MemoryRouter>,
      )
      openBranches()

      await user.click(unassignedSection('IT-1 Headlamp'))
      expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('link', { name: 'DS-2 Unsafe cell operation' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('link', { name: 'Open attack path' }))
      expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('link', { name: 'AP-1 Manipulated firmware' })).toHaveAttribute('aria-current', 'page')
    })

    it('moves into and out of the section with the arrow keys', async () => {
      const user = userEvent.setup()
      renderTree(project, withUnassigned)
      screen.getByRole('link', { name: 'AS-2 Firmware' }).focus()

      await user.keyboard('{ArrowDown}')
      expect(unassignedSection('IT-1 Headlamp')).toHaveFocus()
      await user.keyboard('{ArrowRight}')
      expect(screen.getByRole('link', { name: 'DS-2 Unsafe cell operation' })).toHaveFocus()
      await user.keyboard('{ArrowDown}{ArrowDown}')
      expect(screen.getByRole('link', { name: 'TS-2 Replayed command' })).toHaveFocus()
      await user.keyboard('{ArrowLeft}')
      expect(unassignedSection('IT-1 Headlamp')).toHaveFocus()
      await user.keyboard('{ArrowLeft}')
      expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'false')
      await user.keyboard('{ArrowDown}')
      expect(screen.getByRole('link', { name: 'Rear lights' })).toHaveFocus()
      await user.keyboard('{ArrowUp}{ArrowLeft}')
      expect(screen.getByRole('link', { name: 'IT-1 Headlamp' })).toHaveFocus()
    })
  })

  describe('drag and drop', () => {
    it('links an unassigned element by dropping it on a parent of its item', () => {
      const onLink = vi.fn<NonNullable<FiletreeDragProps['onLink']>>()
      renderDraggable({ onLink })

      fireEvent.dragStart(row('DS-2 Unsafe cell operation'))
      expect(row('DS-2 Unsafe cell operation')).toHaveAttribute('data-drop', 'dragged')
      expect(targets()).toEqual(['AS-1 Long asset name', 'AS-2 Firmware'])

      fireEvent.dragEnter(row('AS-2 Firmware'))
      expect(row('AS-2 Firmware')).toHaveAttribute('data-drop', 'over')
      fireEvent.dragOver(row('AS-2 Firmware'))
      fireEvent.drop(row('AS-2 Firmware'))

      expect(onLink).toHaveBeenCalledWith(
        expect.objectContaining({ node: expect.objectContaining({ id: 'ds-02' }), item: expect.objectContaining({ id: 'i-01' }), parent: undefined }),
        expect.objectContaining({ id: 'a-02' }),
      )
      expect(targets()).toEqual([])
    })

    it('passes the parent of a linked position and does not offer parents that are already linked', () => {
      const onLink = vi.fn<NonNullable<FiletreeDragProps['onLink']>>()
      renderDraggable({ onLink })

      fireEvent.dragStart(row('TS-1 Firmware tampering'))
      expect(targets()).toEqual(['DS-1 Loss of light'])
      fireEvent.drop(row('DS-2 Unsafe cell operation'))
      fireEvent.drop(row('AS-2 Firmware'))
      expect(onLink).not.toHaveBeenCalled()

      fireEvent.drop(row('DS-1 Loss of light'))
      expect(onLink).toHaveBeenCalledWith(
        expect.objectContaining({ parent: expect.objectContaining({ id: 'ds-02' }) }),
        expect.objectContaining({ id: 'ds-01' }),
      )
    })

    it('opens a collapsed branch when an element is held over it', () => {
      vi.useFakeTimers()
      try {
        renderDraggable({ onLink: vi.fn<NonNullable<FiletreeDragProps['onLink']>>() })
        const toggle = screen.getByRole('button', { name: 'Collapse AS-1 Long asset name' })
        fireEvent.click(toggle)
        expect(screen.queryByRole('link', { name: 'DS-1 Loss of light' })).not.toBeInTheDocument()

        fireEvent.dragStart(row('TS-2 Replayed command'))
        // Passing over the branch does not open it.
        fireEvent.dragEnter(row('AS-1 Long asset name'))
        fireEvent.dragLeave(row('AS-1 Long asset name'))
        act(() => vi.advanceTimersByTime(1000))
        expect(toggle).toHaveAttribute('aria-expanded', 'false')

        fireEvent.dragEnter(row('AS-1 Long asset name'))
        act(() => vi.advanceTimersByTime(600))
        expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(row('DS-1 Loss of light')).toHaveAttribute('data-drop', 'target')
      } finally {
        vi.useRealTimers()
      }
    })

    it('opens a collapsed "Unassigned" section, but not after the drag ended', () => {
      vi.useFakeTimers()
      try {
        renderDraggable({ onLink: vi.fn<NonNullable<FiletreeDragProps['onLink']>>() })
        fireEvent.click(unassignedSection('IT-1 Headlamp'))
        const section = unassignedSection('IT-1 Headlamp').closest('[data-filetree-row]')!

        fireEvent.dragStart(row('DS-1 Loss of light'))
        fireEvent.dragEnter(section)
        fireEvent.dragEnd(row('DS-1 Loss of light'))
        act(() => vi.advanceTimersByTime(1000))
        expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'false')

        fireEvent.dragStart(row('DS-1 Loss of light'))
        fireEvent.dragEnter(section)
        act(() => vi.advanceTimersByTime(600))
        expect(unassignedSection('IT-1 Headlamp')).toHaveAttribute('aria-expanded', 'true')
      } finally {
        vi.useRealTimers()
      }
    })

    it('shows the dragged element as a card with its type and ID above its name', () => {
      renderDraggable({ onLink: vi.fn<NonNullable<FiletreeDragProps['onLink']>>() })
      const setDragImage = vi.fn<DataTransfer['setDragImage']>()

      fireEvent.dragStart(row('DS-2 Unsafe cell operation'), { dataTransfer: { setData: vi.fn<DataTransfer['setData']>(), setDragImage } })

      const [preview] = setDragImage.mock.calls[0]
      const [type, name] = preview.querySelectorAll('span')
      expect(type).toHaveTextContent('Damage scenario DS-2')
      expect(name).toHaveTextContent('Unsafe cell operation')
      expect(name).toHaveClass('font-semibold')
      expect(preview.querySelector('svg')).toBeInTheDocument()
    })

    it('offers no target that canLinkTo rules out', () => {
      renderDraggable({ onLink: vi.fn<NonNullable<FiletreeDragProps['onLink']>>(), canLinkTo: (target) => target.id !== 'a-02' })
      fireEvent.dragStart(row('DS-2 Unsafe cell operation'))
      expect(targets()).toEqual(['AS-1 Long asset name'])
    })

    it('ends the drag without a target when it is cancelled', () => {
      renderDraggable({ onLink: vi.fn<NonNullable<FiletreeDragProps['onLink']>>() })
      fireEvent.dragStart(row('AP-1 Manipulated firmware'))
      expect(targets()).toEqual(['TS-1 Firmware tampering', 'TS-2 Replayed command'])
      fireEvent.dragEnd(row('AP-1 Manipulated firmware'))
      expect(targets()).toEqual([])
    })

    it('shows the delete zone only while something is dragged and passes the dropped position', () => {
      const onDelete = vi.fn<NonNullable<FiletreeDragProps['onDelete']>>()
      renderDraggable({ onLink: vi.fn<NonNullable<FiletreeDragProps['onLink']>>(), onDelete })

      fireEvent.dragStart(row('DS-2 Unsafe cell operation'))
      fireEvent.drop(screen.getByText('Delete'))
      expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ node: expect.objectContaining({ code: 'DS-2' }), item: expect.objectContaining({ id: 'i-01' }) }))

      fireEvent.dragStart(row('Rear lights'))
      expect(targets()).toEqual([])
      fireEvent.dragEnd(row('Rear lights'))
      expect(screen.queryByText('Delete')).not.toBeInTheDocument()

      fireEvent.dragStart(row('IT-1 Headlamp'))
      const zone = screen.getByText('Delete')
      fireEvent.dragOver(zone)
      fireEvent.drop(zone)
      expect(onDelete).toHaveBeenLastCalledWith(expect.objectContaining({ node: expect.objectContaining({ id: 'i-01' }) }))
      expect(screen.queryByText('Delete')).not.toBeInTheDocument()
    })

    it('drags nothing without the callbacks and every element to delete it', () => {
      const { unmount } = renderDraggable({})
      expect(document.querySelectorAll('[draggable]')).toHaveLength(0)
      expect(screen.queryByTitle('Drag TS-2 Replayed command')).not.toBeInTheDocument()
      unmount()

      renderDraggable({ onDelete: vi.fn<NonNullable<FiletreeDragProps['onDelete']>>() })
      const rows = Array.from(document.querySelectorAll('[data-filetree-row] > a'), (link) => link.closest('[data-filetree-row]')!)
      // The project is no element, so it stays where it is.
      expect(rows.filter((entry) => entry.getAttribute('draggable') !== 'true')).toEqual([screen.getByRole('link', { name: 'Vehicle lighting' }).closest('[data-filetree-row]')])
      expect(screen.getByTitle('Drag TS-2 Replayed command').closest('[data-filetree-row]')).toHaveAttribute('draggable', 'true')
      expect(screen.queryByTitle('Drag TS-1 Firmware tampering')).not.toBeInTheDocument()
      expect(screen.queryByTitle('Drag Rear lights')).not.toBeInTheDocument()
    })

    it('drags the row, not its link, so Safari shows the drag card instead of its link preview', () => {
      renderDraggable({ onDelete: vi.fn<NonNullable<FiletreeDragProps['onDelete']>>() })
      const links = Array.from(document.querySelectorAll('[draggable="true"] > a'))
      expect(links).not.toHaveLength(0)
      for (const link of links) expect(link).toHaveAttribute('draggable', 'false')
      expect(screen.getByRole('link', { name: /Rear lights/ }).closest('[data-filetree-row]')).toHaveAttribute('draggable', 'true')
    })
  })

  it('shows an empty state below the project', () => {
    renderTree(project, [])
    const navigation = screen.getByRole('navigation', { name: 'Project elements' })
    expect(within(navigation).getByText('No project elements yet.')).toBeInTheDocument()
    expect(within(navigation).getByRole('link', { name: 'Vehicle lighting' })).toHaveAttribute('href', project)
    expect(within(navigation).queryByRole('button')).not.toBeInTheDocument()
  })

  it('scrolls overflowing labels on hover and resets them on leave', async () => {
    const user = userEvent.setup()
    renderTree()
    const link = screen.getByRole('link', { name: 'AS-1 Long asset name' })
    const label = within(link).getByText('Long asset name')
    const cancel = vi.fn<() => void>()
    const animate = vi.fn<(frames: Keyframe[], options: KeyframeAnimationOptions) => Pick<Animation, 'cancel'>>().mockReturnValue({ cancel })
    Object.defineProperty(label, 'scrollWidth', { value: 300 })
    Object.defineProperty(label.parentElement, 'clientWidth', { value: 100 })
    Object.defineProperty(label, 'animate', { value: animate })

    await user.hover(link)
    expect(animate).toHaveBeenCalledOnce()
    expect(animate.mock.calls[0][0].at(-1)).toMatchObject({ transform: 'translateX(-200px)' })
    await user.unhover(link)
    expect(cancel).toHaveBeenCalledOnce()

    fireEvent.focus(link)
    expect(animate).toHaveBeenCalledTimes(2)
    fireEvent.blur(link)
    expect(cancel).toHaveBeenCalledTimes(2)
  })

  it.each(['hover', 'focus'] as const)('keeps scrolling while hover and focus overlap (%s first)', (first) => {
    renderTree()
    const link = screen.getByRole('link', { name: 'AS-1 Long asset name' })
    const label = within(link).getByText('Long asset name')
    const cancel = vi.fn<() => void>()
    const animate = vi.fn<() => Pick<Animation, 'cancel'>>().mockReturnValue({ cancel })
    Object.defineProperty(label, 'scrollWidth', { value: 300 })
    Object.defineProperty(label.parentElement, 'clientWidth', { value: 100 })
    Object.defineProperty(label, 'animate', { value: animate })

    if (first === 'hover') {
      fireEvent.mouseEnter(link)
      fireEvent.focus(link)
    } else {
      fireEvent.focus(link)
      fireEvent.mouseEnter(link)
    }
    expect(animate).toHaveBeenCalledOnce()
    fireEvent.blur(link)
    expect(cancel).not.toHaveBeenCalled()
    fireEvent.focus(link)
    expect(animate).toHaveBeenCalledOnce()

    fireEvent.mouseLeave(link)
    expect(cancel).not.toHaveBeenCalled()
    fireEvent.blur(link)
    expect(cancel).toHaveBeenCalledOnce()

    fireEvent.mouseEnter(link)
    expect(animate).toHaveBeenCalledTimes(2)
  })

  it('keeps labels still when reduced motion is requested', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const user = userEvent.setup()
    renderTree()
    const link = screen.getByRole('link', { name: 'AS-1 Long asset name' })
    const label = within(link).getByText('Long asset name')
    const animate = vi.fn<(frames: Keyframe[], options: KeyframeAnimationOptions) => Animation>()
    Object.defineProperty(label, 'scrollWidth', { value: 300 })
    Object.defineProperty(label.parentElement, 'clientWidth', { value: 100 })
    Object.defineProperty(label, 'animate', { value: animate })

    await user.hover(link)
    expect(animate).not.toHaveBeenCalled()
    expect(link).toHaveAttribute('title', 'Asset: AS-1 Long asset name · IT-1 Headlamp')
  })
})
