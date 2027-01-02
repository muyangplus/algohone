/**
 * Help page: capabilities, workflow, safety boundary, and skill name.
 *
 * @module @muyangplus/algohone/client/help
 */
import type { ReactElement } from 'react';
import type { SidebarSettings, WorkbenchState } from '../api/contract.js';
/** Help tab: capabilities, workflow, safety boundary, skill name. */
export declare function HelpTab(props: {
    readonly state: WorkbenchState;
    readonly onGuide: () => void;
    readonly sidebar: SidebarSettings;
    readonly onSidebar: (change: Partial<SidebarSettings>) => void;
}): ReactElement;
