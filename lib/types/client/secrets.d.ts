import type { ReactElement } from 'react';
import type { SecretsState } from '../api/contract.js';
import type { Tone } from './layout.js';
import type { RunAction } from './shared.js';
export declare function secretsTone(secrets: SecretsState): Tone;
export declare function secretsStatus(secrets: SecretsState): string;
/** Asks for the master password, and leads to the page that deals with damaged files. */
export declare function SecretsBanner(props: {
    readonly secrets: SecretsState;
    readonly disabled: boolean;
    readonly run: RunAction;
    /** Open the page with the other settings; left out when it is already open. */
    readonly onManage: (() => void) | undefined;
}): ReactElement | null;
/** Detail page of the remembered passwords and keys. */
export declare function SecretsDetail(props: {
    readonly secrets: SecretsState;
    readonly disabled: boolean;
    readonly run: RunAction;
}): ReactElement;
