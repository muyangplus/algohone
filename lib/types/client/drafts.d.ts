import type { ReactElement } from 'react';
import type { InboxItem, WorkbenchAction } from '../api/contract.js';
/** Banner while changes of a model wait; it opens the window. */
export declare function DraftBanner(): ReactElement | null;
export declare function DraftDialog(props: {
    readonly item: InboxItem;
    /** Resolves to what went wrong, or `null`. */
    readonly change: (action: Extract<WorkbenchAction, {
        kind: 'draft-apply' | 'draft-dismiss';
    }>) => Promise<string | null>;
    /** Files of the problems changed. */
    readonly onWritten: () => void;
    readonly onClose: () => void;
}): ReactElement;
