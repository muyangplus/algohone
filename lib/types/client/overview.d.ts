/**
 * Overview page: overall progress, what to do next, and the state of everything else.
 *
 * @module @muyangplus/algohone/client/overview
 */
import type { ReactElement } from 'react';
import type { WorkbenchState } from '../api/contract.js';
import type { RunAction, TabKey } from './shared.js';
/** Overview tab: overall progress, what to do next, and the state of everything else. */
export declare function OverviewTab(props: {
    readonly state: WorkbenchState;
    readonly busy: string | null;
    readonly run: RunAction;
    readonly onNavigate: (tab: TabKey) => void;
    /** The panel shows no header, so nothing here leads to the pages about the workbench itself. */
    readonly bare: boolean;
    /** Leave out the offers of an update and of the guide. */
    readonly quiet: boolean;
    readonly onCreate: () => void;
    readonly onGuide: () => void;
    readonly onGuideDone: () => void;
    readonly onOpenProblem: (name: string) => void;
}): ReactElement;
