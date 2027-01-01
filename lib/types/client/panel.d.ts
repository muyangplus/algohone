import type { ReactElement } from 'react';
/** Panel identity shared with the sidebar row key. */
export declare const WORKBENCH_PANEL_ID = "algohone";
/**
 * Render the workbench page with its own crash boundary.
 * @param props.linked - the address of the page belongs to the panel, and can name what to open.
 */
export declare function WorkbenchPanel({ linked }: {
    readonly linked?: boolean;
}): ReactElement;
