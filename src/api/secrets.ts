/**
 * Passwords and API keys the user asked to remember, encrypted by the workbench itself with AES-256-GCM.
 *
 * `secrets.json` holds the ciphertexts. The random key that opens them is in `secrets.key` next to it, or, once the user
 * sets a master password, only inside `secrets.json`, sealed with a key derived from that password by scrypt. Changing the
 * protection always makes a new key, so an old copy of `secrets.key` does not open what is saved later.
 *
 * @module @muyangplus/algohone/api/secrets
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scrypt } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { SecretsState } from './contract.js'
import type { SystemPasswords } from './system-passwords.js'

const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16
/** Takes about half a second and 128 MB for every guess. */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }
const MIN_PASSWORD = 8
const MAX_PASSWORD = 1024
/** Name the key itself is sealed under. */
const MASTER = 'master'

/** Something the user can act on; the message can be shown as it is. */
export class SecretError extends Error {}

/** The master password has to be entered first. */
export class LockedError extends SecretError {
  constructor() {
    super('保存的密码已锁定，请先在面板中输入主密码')
  }
}

/** Contents of `secrets.json`. Ciphertexts are base64 of IV, tag and data. */
interface Stored {
  readonly version: 1
  /** {@link idOf} the key in use; empty before the first one. */
  readonly key: string
  readonly master?: { readonly salt: string; readonly sealed: string }
  readonly entries: Readonly<Record<string, string>>
}

const EMPTY: Stored = { version: 1, key: '', entries: {} }

const idOf = (key: Buffer): string => createHash('sha256').update(key).digest('hex').slice(0, 16)

/** The name is authenticated as well, so a ciphertext cannot be moved to another connection. */
function seal(key: Buffer, name: string, text: Buffer): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(name))
  const data = Buffer.concat([cipher.update(text), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

/** @throws when the key is wrong or the content was changed. */
function open(key: Buffer, name: string, sealed: string): Buffer {
  const bytes = Buffer.from(sealed, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
    .setAAD(Buffer.from(name)).setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
  return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()])
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // The same characters can be typed in more than one way, depending on the keyboard and the system.
    scrypt(password.normalize('NFKC'), salt, KEY_BYTES, SCRYPT, (error, key) => { if (error === null) resolve(key); else reject(error) })
  })
}

/** Replace a file in one step; only the user can read it. */
function replace(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  try {
    writeFileSync(temporary, text, { mode: 0o600 })
    renameSync(temporary, file)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

const isText = (value: unknown): value is string => typeof value === 'string'
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export class SecretVault {
  private readonly file: string
  private readonly keyFile: string
  /** The key, once the master password was entered. */
  private unlocked: Buffer | undefined
  /** The last change of each name, so that moving a password and replacing it do not overlap. */
  private readonly turns = new Map<string, Promise<unknown>>()
  private moving: Promise<void> | undefined
  private moveError: string | undefined

  /**
   * @param homeDir - data directory of the workbench.
   * @param system - what earlier versions left with the operating system.
   */
  constructor(homeDir: string, private readonly system: SystemPasswords) {
    this.file = join(homeDir, 'secrets.json')
    this.keyFile = join(homeDir, 'secrets.key')
  }

  state(): SecretsState {
    const waiting = this.system.names().length
    const base = { waiting, moving: this.moving !== undefined, ...(this.moveError === undefined || waiting === 0 ? {} : { moveError: this.moveError }) }
    try {
      const stored = this.read()
      const status = stored.master !== undefined ? this.masterKey(stored) === undefined ? 'locked' : 'open' : this.opens(stored) ? 'open' : 'broken'
      return { ...base, master: stored.master !== undefined, status, count: Object.keys(stored.entries).length }
    } catch {
      return { ...base, master: false, status: 'broken', count: 0 }
    }
  }

  /** Whether the master password has to be entered before anything can be read. */
  locked(): boolean {
    return this.state().status === 'locked'
  }

  /** Whether a secret is remembered under this name. */
  has(name: string): boolean {
    if (this.system.names().includes(name)) return true
    try {
      return Object.hasOwn(this.read().entries, name)
    } catch {
      return false
    }
  }

  async get(name: string): Promise<string> {
    return this.turn(name, async () => {
      if (!Object.hasOwn(this.read().entries, name) && this.system.names().includes(name)) await this.move(name)
      return this.reveal(name)
    })
  }

  async set(name: string, value: string): Promise<void> {
    await this.turn(name, async () => {
      this.store(name, value)
      // When this fails the name stays listed, and the next move only deletes it.
      if (this.system.names().includes(name)) await this.system.delete(name).catch(() => undefined)
    })
  }

  async delete(name: string): Promise<void> {
    await this.turn(name, async () => {
      if (!this.has(name)) return
      const stored = this.read()
      if (Object.hasOwn(stored.entries, name)) {
        const { [name]: _, ...entries } = stored.entries
        this.write({ ...stored, entries })
      }
      if (this.system.names().includes(name)) await this.system.delete(name)
    })
  }

  /** Move everything earlier versions left with the operating system. What fails stays there, and can be tried again. */
  moveAll(): Promise<void> {
    if (this.moving !== undefined) return this.moving
    const names = this.system.names()
    if (names.length === 0 || this.state().status !== 'open') return Promise.resolve()
    const move = async (): Promise<void> => {
      this.moveError = undefined
      for (const name of names) await this.turn(name, () => this.move(name)).catch((error: Error) => { this.moveError ??= error.message })
    }
    this.moving = move().finally(() => { this.moving = undefined })
    return this.moving
  }

  /** Set or change the master password. */
  async protect(password: unknown, current: unknown): Promise<void> {
    if (!isText(password) || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw new SecretError(`主密码至少要 ${MIN_PASSWORD} 个字符`)
    const before = await this.confirm(current)
    const salt = randomBytes(16)
    const outer = await derive(password, salt)
    const key = this.rekey(before, (next) => ({ salt: salt.toString('base64'), sealed: seal(outer, MASTER, next) }))
    this.unlocked = key
    rmSync(this.keyFile, { force: true })
  }

  /** Go back to opening without a password. */
  async unprotect(current: unknown): Promise<void> {
    if (this.read().master === undefined) return
    const before = await this.confirm(current)
    // Until `secrets.json` is replaced it still has the master password, and the key file is ignored.
    this.rekey(before, (next) => { this.writeKey(next); return undefined })
    this.unlocked = undefined
  }

  async unlock(password: unknown): Promise<void> {
    if (this.read().master !== undefined) this.unlocked = (await this.confirm(password)).key
  }

  /** Forget everything, and the master password with it. @throws when the operating system still keeps some of it. */
  async reset(): Promise<void> {
    await this.moving
    rmSync(this.file, { force: true })
    rmSync(this.keyFile, { force: true })
    this.unlocked = undefined
    for (const name of this.system.names()) {
      await this.turn(name, () => this.system.delete(name)).catch((error: Error) => { throw new SecretError(`还有密码留在操作系统中，没有删除：${error.message}`) })
    }
  }

  // ── files ─────────────────────────────────────────────────────────────

  /** @throws {SecretError} when the file is damaged; it is never taken for an empty one, since that would overwrite it. */
  private read(): Stored {
    let text: string
    try {
      text = readFileSync(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY
      throw new SecretError(`读不出 secrets.json：${(error as Error).message}`)
    }
    try {
      const value: unknown = JSON.parse(text)
      if (isRecord(value) && value.version === 1 && isText(value.key) && isRecord(value.entries) && Object.values(value.entries).every(isText)
        && (value.master === undefined || isRecord(value.master) && isText(value.master.salt) && isText(value.master.sealed))) return value as unknown as Stored
    } catch { /* reported below */ }
    throw new SecretError('保存密码的文件 secrets.json 已损坏')
  }

  private write(stored: Stored): void {
    replace(this.file, `${JSON.stringify(stored, null, 2)}\n`)
  }

  private readKey(): Buffer | undefined {
    try {
      const key = Buffer.from(readFileSync(this.keyFile, 'utf8').trim(), 'base64')
      return key.length === KEY_BYTES ? key : undefined
    } catch {
      return undefined
    }
  }

  private writeKey(key: Buffer): void {
    replace(this.keyFile, `${key.toString('base64')}\n`)
  }

  // ── keys ──────────────────────────────────────────────────────────────

  /** The unlocked key, unless another process has changed the protection since. */
  private masterKey(stored: Stored): Buffer | undefined {
    return this.unlocked !== undefined && idOf(this.unlocked) === stored.key ? this.unlocked : undefined
  }

  private opens(stored: Stored): boolean {
    if (Object.keys(stored.entries).length === 0) return true
    const key = this.readKey()
    return key !== undefined && idOf(key) === stored.key
  }

  /** @throws {SecretError} when it is locked or the key file is gone. */
  private keyOf(stored: Stored): Buffer {
    if (stored.master !== undefined) {
      const key = this.masterKey(stored)
      if (key === undefined) throw new LockedError()
      return key
    }
    if (!this.opens(stored)) throw new SecretError('用来解密的 secrets.key 丢失或不匹配，保存的密码解不开')
    const key = this.readKey()
    if (key !== undefined) return key
    const made = randomBytes(KEY_BYTES)
    this.writeKey(made)
    return made
  }

  /** Check the current master password, if there is one. */
  private async confirm(password: unknown): Promise<{ readonly key: Buffer; readonly id: string }> {
    const stored = this.read()
    if (stored.master === undefined) return { key: this.keyOf(stored), id: stored.key }
    if (!isText(password) || password === '' || password.length > MAX_PASSWORD) throw new SecretError('请输入主密码')
    const outer = await derive(password, Buffer.from(stored.master.salt, 'base64'))
    try {
      return { key: open(outer, MASTER, stored.master.sealed), id: stored.key }
    } catch {
      throw new SecretError('主密码不正确')
    }
  }

  /** Encrypt everything again with a new key. */
  private rekey(before: { readonly key: Buffer; readonly id: string }, master: (key: Buffer) => Stored['master']): Buffer {
    const stored = this.read()
    // Deriving took a while. An empty vault has no id until something is saved.
    if (stored.key !== before.id && !(before.id === '' && stored.master === undefined && idOf(before.key) === stored.key)) throw new SecretError('保存的密码刚才有改动，请再试一次')
    const key = randomBytes(KEY_BYTES)
    const entries = Object.fromEntries(Object.entries(stored.entries).map(([name, sealed]) => [name, seal(key, name, this.decrypt(before.key, name, sealed))]))
    const next = master(key)
    this.write({ version: 1, key: idOf(key), ...(next === undefined ? {} : { master: next }), entries })
    return key
  }

  // ── entries ───────────────────────────────────────────────────────────

  private decrypt(key: Buffer, name: string, sealed: string): Buffer {
    try {
      return open(key, name, sealed)
    } catch {
      throw new SecretError('保存的内容已损坏，解不开')
    }
  }

  private reveal(name: string): string {
    const stored = this.read()
    const sealed = Object.hasOwn(stored.entries, name) ? stored.entries[name] : undefined
    if (sealed === undefined) throw new SecretError('没有保存这个密码')
    return this.decrypt(this.keyOf(stored), name, sealed).toString('utf8')
  }

  private store(name: string, value: string): void {
    const stored = this.read()
    const key = this.keyOf(stored)
    this.write({ ...stored, key: idOf(key), entries: { ...stored.entries, [name]: seal(key, name, Buffer.from(value)) } })
  }

  /** Take one secret over from the operating system. It is deleted there only after it could be read back here. */
  private async move(name: string): Promise<void> {
    if (!this.system.names().includes(name)) return
    if (!Object.hasOwn(this.read().entries, name)) {
      this.keyOf(this.read())
      const value = await this.system.get(name)
      this.store(name, value)
      if (this.reveal(name) !== value) throw new SecretError('保存后读出的内容不一致')
    }
    await this.system.delete(name)
  }

  private turn<T>(name: string, work: () => Promise<T>): Promise<T> {
    const result = (this.turns.get(name) ?? Promise.resolve()).then(work, work)
    const settled = result.catch(() => undefined).then(() => { if (this.turns.get(name) === settled) this.turns.delete(name) })
    this.turns.set(name, settled)
    return result
  }
}
