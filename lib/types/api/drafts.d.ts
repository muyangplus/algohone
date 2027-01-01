import type { DraftChange } from './contract.js';
/** 一个文件开始时的状态：大小、原文件与副本的修改时间。 */
type Origin = readonly [size: number, original: number, copy: number];
/** 副本中各文件开始时的状态，以相对题目目录的路径为键。 */
export type Origins = Readonly<Record<string, Origin>>;
/** 复制一道题。@returns 各文件开始时的状态。 */
export declare function copyProblem(from: string, to: string): Promise<Origins>;
interface Difference {
    readonly path: string;
    readonly kind: DraftChange['kind'];
    readonly conflict: boolean;
}
/** 副本与现在的题目有哪些不同。 */
export declare function differences(original: string, copy: string, origins: Origins): Promise<Difference[]>;
/** 逐行比较两段文字，写成 unified diff。 */
export declare function lineDiff(before: string, after: string): {
    readonly text: string;
    readonly added: number;
    readonly removed: number;
};
/** 供使用者核对的改动，含逐行差异。 */
export declare function describeChanges(problem: string, original: string, copy: string, origins: Origins): Promise<DraftChange[]>;
/** 把选中的文件写回题目。@returns 没有写入的文件与原因。 */
export declare function writeBack(original: string, copy: string, origins: Origins, paths: readonly string[]): Promise<string[]>;
/** 副本与题目已经相同时，带回副本中较新的检查结果。 */
export declare function takeRecords(original: string, copy: string): Promise<void>;
export {};
