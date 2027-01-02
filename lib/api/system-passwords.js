/**
 * Passwords that earlier versions left with the operating system: DPAPI on Windows, the login keychain on macOS,
 * the GNOME keyring on Linux. They are only read and deleted here, through `password_vault.py`, to move them into the
 * {@link SecretVault}; nothing new goes there.
 *
 * @module @muyangplus/algohone/api/system-passwords
 */
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
/** Contents of the GNOME keyring files. */
function keyrings() {
    const folder = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'keyrings');
    try {
        return readdirSync(folder).filter((file) => file.endsWith('.keyring')).map((file) => readFileSync(join(folder, file), 'latin1'));
    }
    catch {
        return [];
    }
}
export class SystemPasswords {
    file;
    run;
    /**
     * @param file - lists the names, and on Windows holds the encrypted passwords.
     * @param run - runs the script.
     */
    constructor(file, run) {
        this.file = file;
        this.run = run;
    }
    /** Names still kept by the operating system; does not ask it. */
    names() {
        try {
            return Object.keys(JSON.parse(readFileSync(this.file, 'utf8')));
        }
        catch {
            return [];
        }
    }
    /**
     * Names of passwords that sit readable in an unencrypted keyring file and are not in {@link names}: early versions lost
     * track of them when deleting failed, so nothing will move them.
     */
    exposed() {
        if (process.platform !== 'linux')
            return [];
        const known = this.names();
        // Encrypted files start with `GnomeKeyring`.
        const found = keyrings().filter((text) => text.startsWith('[')).flatMap((text) => text.match(/\bAHO_LOGIN_[0-9A-F]{24}\b/g) ?? []);
        return [...new Set(found)].filter((name) => !known.includes(name));
    }
    async get(name) {
        const stdout = await this.act('get', name);
        return JSON.parse(stdout.slice(stdout.indexOf('[password] ') + '[password] '.length));
    }
    async delete(name) {
        await this.act('delete', name);
    }
    async act(action, name) {
        const result = await this.run([action, name, '--file', this.file]);
        if (!result.ok)
            throw new Error(/^\[error\] (.+)$/m.exec(result.stderr)?.[1]?.trim() ?? '系统没有回应');
        return result.stdout;
    }
}
//# sourceMappingURL=system-passwords.js.map