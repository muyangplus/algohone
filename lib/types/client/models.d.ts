import type { ReactElement } from 'react';
import type { ModelEntry } from '../api/contract.js';
import type { Tone } from './layout.js';
import type { RunAction } from './shared.js';
export declare function modelTone(entry: ModelEntry): Tone;
export declare function modelStatus(entry: ModelEntry): string;
/** Form of one model; without `entry` a new one. Give it a `key` of its own per entry. */
export declare function ModelDetail(props: {
    readonly entry: ModelEntry | undefined;
    readonly models: readonly ModelEntry[];
    readonly disabled: boolean;
    readonly run: RunAction;
    /** Receives the id of a saved model, or nothing after one was removed. */
    readonly onDone: (id: string | undefined) => void;
}): ReactElement;
