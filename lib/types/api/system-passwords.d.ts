import type { CommandResult } from './contract.js';
/** Runs `password_vault.py`. */
type RunScript = (args: readonly string[]) => Promise<CommandResult>;
export declare class SystemPasswords {
    private readonly file;
    private readonly run;
    /**
     * @param file - lists the names, and on Windows holds the encrypted passwords.
     * @param run - runs the script.
     */
    constructor(file: string, run: RunScript);
    /** Names still kept by the operating system; does not ask it. */
    names(): string[];
    /**
     * Names of passwords that sit readable in an unencrypted keyring file and are not in {@link names}: early versions lost
     * track of them when deleting failed, so nothing will move them.
     */
    exposed(): string[];
    get(name: string): Promise<string>;
    delete(name: string): Promise<void>;
    private act;
}
export {};
