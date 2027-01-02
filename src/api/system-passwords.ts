/**
 * Passwords that earlier versions left with the operating system: DPAPI on Windows, the login keychain on macOS,
 * the GNOME keyring on Linux. They are only read and deleted here, through `password_vault.py`, to move them into the
 * {@link SecretVault}; nothing new goes there.
 *
 * @module @muyangplus/algohone/api/system-passwords
 */
import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { CommandResult } from './contract.js'

/** Runs `password_vault.py`. */
type RunScript = (args: readonly string[]) => Promise<CommandResult>

/** Contents of the GNOME keyring files. */
function keyrings(): string[] {
  const folder = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'keyrings')
  try {
    return readdirSync(folder).filter((file) => file.endsWith('.keyring')).map((file) => readFileSync(join(folder, file), 'latin1'))
  } catch {
    return []
  }
}

export class SystemPasswords {
  /**
   * @param file - lists the names, and on Windows holds the encrypted passwords.
   * @param run - runs the script.
   */
  constructor(private readonly file: string, private readonly run: RunScript) {}

  /** Names still kept by the operating system; does not ask it. */
  names(): string[] {
    try {
      return Object.keys(JSON.parse(readFileSync(this.file, 'utf8')) as object)
    } catch {
      return []
    }
  }

  /**
   * Names of passwords that sit readable in an unencrypted keyring file and are not in {@link names}: early versions lost
   * track of them when deleting failed, so nothing will move them.
   */
  exposed(): string[] {
    if (process.platform !== 'linux') return []
    const known = this.names()
    // Encrypted files start with `GnomeKeyring`.
    const found = keyrings().filter((text) => text.startsWith('[')).flatMap((text) => text.match(/\bAHO_LOGIN_[0-9A-F]{24}\b/g) ?? [])
    return [...new Set(found)].filter((name) => !known.includes(name))
  }

  async get(name: string): Promise<string> {
    const stdout = await this.act('get', name)
    return JSON.parse(stdout.slice(stdout.indexOf('[password] ') + '[password] '.length)) as string
  }

  async delete(name: string): Promise<void> {
    await this.act('delete', name)
  }

  private async act(action: 'get' | 'delete', name: string): Promise<string> {
    const result = await this.run([action, name, '--file', this.file])
    if (!result.ok) throw new Error(/^\[error\] (.+)$/m.exec(result.stderr)?.[1]?.trim() ?? '系统没有回应')
    return result.stdout
  }
}
