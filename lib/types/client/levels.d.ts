import type { ReactElement } from 'react';
import type { OjProfile } from '../api/contract.js';
import type { RunAction } from './shared.js';
/** Shows nothing for an OJ other than HOJ. Mount it with a key that changes with what is saved. */
export declare function LevelMap({ profile, disabled, run }: {
    readonly profile: OjProfile;
    readonly disabled: boolean;
    readonly run: RunAction;
}): ReactElement | null;
