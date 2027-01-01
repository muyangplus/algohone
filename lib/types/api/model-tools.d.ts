import type { ActionOutcome, PresetDetail, WorkbenchAction } from './contract.js';
import type { ToolSpec } from './model-client.js';
/** 工具执行失败，说明给模型看。 */
export declare class ToolError extends Error {
}
/** 工具要用到的环境。 */
export interface Workspace {
    /** 副本所在的目录。 */
    readonly root: string;
    /** 可以使用的题目，相对 {@link root}。 */
    readonly problems: readonly string[];
    /** 这些题目在工作台中的绝对路径，与 {@link problems} 一一对应；指令里用的是它们。 */
    readonly originals: readonly string[];
    readonly skillDir: string;
    /** 在副本上执行一项操作。 */
    readonly act: (action: WorkbenchAction) => Promise<ActionOutcome>;
    readonly script: (file: readonly string[], args: readonly string[]) => Promise<ActionOutcome>;
    readonly preset: (id?: string) => Promise<PresetDetail>;
    readonly summary: (preset: PresetDetail) => object;
    readonly topics: (preset: PresetDetail) => readonly string[];
    readonly propose: (input: {
        readonly kind: unknown;
        readonly items: unknown;
        readonly note?: unknown;
    }) => Promise<{
        readonly kept: number;
        readonly same: number;
    }>;
}
type Input = Readonly<Record<string, unknown>>;
/** 发给模型的工具说明。 */
export declare const TOOL_SPECS: readonly ToolSpec[];
/** 这次调用在做什么，显示给使用者。 */
export declare function toolStep(name: string, input: Input): string;
/** 执行一次工具调用。参数不对、文件不存在等情况以文字告诉模型，由它改正。 */
export declare function runTool(name: string, input: Input, workspace: Workspace, expected: (error: unknown) => boolean): Promise<string>;
export {};
