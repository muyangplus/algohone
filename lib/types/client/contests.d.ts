import type { ReactElement } from 'react';
import type { WorkbenchState } from '../api/contract.js';
import type { RunAction } from './shared.js';
/** Contests tab: saved plans, new plan form, build. */
export declare function ContestsTab(props: {
    readonly state: WorkbenchState;
    readonly busy: string | null;
    readonly run: RunAction;
    /** Id of the contest on screen; `null` shows the first one. */
    readonly contestId: string | null;
    readonly onContest: (id: string | null) => void;
    readonly onConnect: () => void;
    readonly onOpenProblem: (name: string) => void;
}): ReactElement;
