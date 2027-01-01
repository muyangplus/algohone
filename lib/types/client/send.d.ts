import type { ReactElement, ReactNode } from 'react';
import type { InboxItem, InboxState, ModelEntry, ModelUsage, PanelHost, WorkbenchAction, WorkbenchState } from '../api/contract.js';
/** An instruction before it is sent. */
export interface Instruction {
    /** What it is about, in a few words. */
    readonly label: string;
    readonly text: string;
    /** Name of the problem it belongs to. */
    readonly about?: string;
    /** Names of the problems it concerns; `about` when omitted. Models cannot do the ones without any. */
    readonly problems?: readonly string[];
}
/** Whether a model can be used, as far as is known without asking it. */
export declare const isUsable: (model: ModelEntry) => boolean;
interface Sender {
    readonly host: PanelHost;
    readonly root: string;
    readonly inbox: InboxState;
    readonly error: string | null;
    /** Asks first, unless the user turned that off. */
    readonly send: (instruction: Instruction) => void;
    readonly change: (action: Extract<WorkbenchAction, {
        kind: 'inbox-send' | 'inbox-remove' | 'inbox-confirm' | 'model-stop' | 'draft-apply' | 'draft-dismiss';
    }>) => Promise<string | null>;
    /** Some model can take an instruction. */
    readonly hasModel: boolean;
    /** Show what a model changed. */
    readonly review: (item: InboxItem) => void;
}
/** Holds the instructions of the workbench and shows the confirmation. */
export declare function SendProvider(props: {
    readonly state: WorkbenchState | null;
    /** An agent finished an instruction, so the files may have changed. */
    readonly onFinished: () => void;
    readonly children: ReactNode;
}): ReactElement;
/** The instructions of this workbench and how to send one. */
export declare function useSender(): Sender;
/** Buttons that send an instruction, or copy it for an agent that cannot receive one. */
export declare function SendPrompt(props: Instruction & {
    /** Text of the button that sends. */
    readonly action?: string;
    readonly primary?: boolean;
    readonly disabled?: boolean;
}): ReactElement;
/** Tokens in the unit people read them in. */
export declare function usageText({ input, output }: ModelUsage): string;
/** The latest instruction about one problem. */
export declare function ProblemInbox(props: {
    readonly name: string;
}): ReactElement | null;
/** Overview card: who is listening, the latest instructions, and the setting. */
export declare function InboxCard(): ReactElement;
export {};
