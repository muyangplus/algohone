/**
 * Addresses that open a page of the standalone panel, such as `#problem=dp%2Fbags&view=verify`. Other programs build
 * them, so the names are part of the external interface in `docs/api.md`.
 *
 * @module @muyangplus/algohone/client/link
 */
import type { ProblemView } from './problems.js';
import type { TabKey } from './shared.js';
export interface PanelLink {
    readonly tab: TabKey;
    /** Path relative to the workbench root. */
    readonly problem?: string;
    readonly view?: ProblemView;
    /** Id of a contest plan. */
    readonly contest?: string;
    /** Open the form for a new problem. */
    readonly create: boolean;
    /** Leave out the header; the page around the panel has its own navigation. */
    readonly bare: boolean;
}
/** The same as the text after `#`, without `bare`: that belongs to the page around the panel. */
export declare function writeLink(link: Omit<PanelLink, 'bare'>): string;
/** Read the part of an address after `#`; `undefined` when it asks for nothing. Unknown names are ignored. */
export declare function readLink(hash: string): PanelLink | undefined;
