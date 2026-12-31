/** Replace the tags. */
export declare function replaceTags(text: string, tags: readonly string[]): string;
/** Replace the difficulty. */
export declare function replaceDifficulty(text: string, difficulty: number): string;
/** Choose what the statement shows; its fields that are not given here are kept. */
export declare function replaceStatement(text: string, hide: readonly string[], misleading: boolean): string;
/**
 * Replace a `spec.json` in one step, so that a crash cannot leave half of it. The new file keeps the permissions
 * of the old one; otherwise Git reports a change of mode.
 */
export declare function writeSpec(file: string, text: string): Promise<void>;
