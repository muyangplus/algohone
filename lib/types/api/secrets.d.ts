import type { SecretsState } from './contract.js';
import type { SystemPasswords } from './system-passwords.js';
/** Something the user can act on; the message can be shown as it is. */
export declare class SecretError extends Error {
}
/** The master password has to be entered first. */
export declare class LockedError extends SecretError {
    constructor();
}
export declare class SecretVault {
    private readonly system;
    private readonly file;
    private readonly keyFile;
    /** The key, once the master password was entered. */
    private unlocked;
    /** The last change of each name, so that moving a password and replacing it do not overlap. */
    private readonly turns;
    private moving;
    private moveError;
    /**
     * @param homeDir - data directory of the workbench.
     * @param system - what earlier versions left with the operating system.
     */
    constructor(homeDir: string, system: SystemPasswords);
    state(): SecretsState;
    /** Whether the master password has to be entered before anything can be read. */
    locked(): boolean;
    /** Whether a secret is remembered under this name. */
    has(name: string): boolean;
    get(name: string): Promise<string>;
    set(name: string, value: string): Promise<void>;
    delete(name: string): Promise<void>;
    /** Move everything earlier versions left with the operating system. What fails stays there, and can be tried again. */
    moveAll(): Promise<void>;
    /** Set or change the master password. */
    protect(password: unknown, current: unknown): Promise<void>;
    /** Go back to opening without a password. */
    unprotect(current: unknown): Promise<void>;
    unlock(password: unknown): Promise<void>;
    /** Forget everything, and the master password with it. @throws when the operating system still keeps some of it. */
    reset(): Promise<void>;
    /** @throws {SecretError} when the file is damaged; it is never taken for an empty one, since that would overwrite it. */
    private read;
    private write;
    private readKey;
    private writeKey;
    /** The unlocked key, unless another process has changed the protection since. */
    private masterKey;
    private opens;
    /** @throws {SecretError} when it is locked or the key file is gone. */
    private keyOf;
    /** Check the current master password, if there is one. */
    private confirm;
    /** Encrypt everything again with a new key. */
    private rekey;
    private decrypt;
    private reveal;
    private store;
    /** Take one secret over from the operating system. It is deleted there only after it could be read back here. */
    private move;
    private turn;
}
