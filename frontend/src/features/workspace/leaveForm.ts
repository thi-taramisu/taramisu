import type { Location, NavigateOptions } from 'react-router-dom'

/** For the navigation away from an element that was just deleted: its unsaved edits are gone with it. */
export const AFTER_DELETE: NavigateOptions = { state: { afterDelete: true } }

export function isAfterDelete({ state }: Location) {
  return (state as { afterDelete?: boolean } | null)?.afterDelete === true
}

const page = ({ pathname }: Location) => pathname.replace(/\/+$/, '')
const showsGraph = ({ search }: Location) => new URLSearchParams(search).get('view') === 'graph'

/** True if the form on the page does not survive the navigation: another page or tab, or the graph in its place. */
export function leavesForm(current: Location, next: Location) {
  return page(current) !== page(next) || showsGraph(current) !== showsGraph(next)
}
