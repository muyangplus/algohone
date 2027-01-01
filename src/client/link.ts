/**
 * Addresses that open a page of the standalone panel, such as `#problem=dp%2Fbags&view=verify`. Other programs build
 * them, so the names are part of the external interface in `docs/api.md`.
 *
 * @module @muyangplus/algohone/client/link
 */
import type { ProblemView } from './problems.js'
import type { TabKey } from './shared.js'

const VIEWS: readonly ProblemView[] = ['files', 'write', 'data', 'verify', 'publish', 'git']
const TABS: readonly TabKey[] = ['overview', 'problems', 'oj', 'contests', 'templates', 'git', 'environments', 'update', 'help']

export interface PanelLink {
  readonly tab: TabKey
  /** Path relative to the workbench root. */
  readonly problem?: string
  readonly view?: ProblemView
  /** Id of a contest plan. */
  readonly contest?: string
  /** Open the form for a new problem. */
  readonly create: boolean
  /** Leave out the header; the page around the panel has its own navigation. */
  readonly bare: boolean
}

/** The same as the text after `#`, without `bare`: that belongs to the page around the panel. */
export function writeLink(link: Omit<PanelLink, 'bare'>): string {
  if (link.create) return 'new'
  const query = new URLSearchParams()
  if (link.problem !== undefined) query.set('problem', link.problem)
  else if (link.contest !== undefined) query.set('contest', link.contest)
  else query.set('tab', link.tab)
  if (link.problem !== undefined && link.view !== undefined) query.set('view', link.view)
  return query.toString()
}

/** Read the part of an address after `#`; `undefined` when it asks for nothing. Unknown names are ignored. */
export function readLink(hash: string): PanelLink | undefined {
  const query = new URLSearchParams(hash.replace(/^#/, ''))
  const problem = query.get('problem') || undefined
  const contest = query.get('contest') || undefined
  const create = query.has('new')
  const bare = query.has('bare')
  const wanted = TABS.find((tab) => tab === query.get('tab'))
  if (problem === undefined && contest === undefined && !create && !bare && wanted === undefined) return undefined
  const view = VIEWS.find((entry) => entry === query.get('view'))
  return {
    tab: problem !== undefined || create ? 'problems' : contest !== undefined ? 'contests' : wanted ?? 'overview', create, bare,
    ...(contest === undefined ? {} : { contest }),
    ...(problem === undefined ? {} : { problem }), ...(problem === undefined || view === undefined ? {} : { view }),
  }
}
