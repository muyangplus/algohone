/**
 * 自己加密保存的密码与密钥。不用安装依赖，CI 在 Windows、macOS 与 Linux 上运行。
 */
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { SecretVault } from '../lib/api/secrets.js'

const NONE = { names: () => [], get: () => assert.fail(), delete: () => assert.fail() }
const VALUES = { ONE: 'p"a\'ss $w\\ord %PATH% `x`', TWO: `密码 é ${'长'.repeat(60)}` }

async function place(t) {
  const home = join(mkdtempSync(join(tmpdir(), 'aho-secrets-')), '中文 目录')
  t.after(() => rmSync(join(home, '..'), { recursive: true, force: true }))
  const open = (system = NONE) => new SecretVault(home, system)
  const vault = open()
  for (const [name, value] of Object.entries(VALUES)) await vault.set(name, value)
  const [file, keyFile] = [join(home, 'secrets.json'), join(home, 'secrets.key')]
  return { open, vault, file, keyFile, stored: () => JSON.parse(readFileSync(file, 'utf8')) }
}

const check = async (vault) => { for (const [name, value] of Object.entries(VALUES)) assert.equal(await vault.get(name), value) }

test('保存、覆盖、删除，文件中没有原文，只有本人能读', async (t) => {
  const { open, vault, file, keyFile, stored } = await place(t)
  await check(open())
  const text = readFileSync(file, 'utf8')
  for (const value of Object.values(VALUES)) for (const form of ['utf8', 'base64', 'hex']) assert.ok(!text.includes(Buffer.from(value).toString(form)))
  assert.ok(!text.includes(readFileSync(keyFile, 'utf8').trim()))
  if (process.platform !== 'win32') for (const path of [file, keyFile]) assert.equal(statSync(path).mode & 0o777, 0o600)
  const before = stored().entries.ONE
  await vault.set('ONE', VALUES.ONE)
  assert.notEqual(stored().entries.ONE, before, '同样的内容每次的密文应当不同')
  await vault.set('ONE', 'new')
  assert.equal(await open().get('ONE'), 'new')
  await vault.delete('ONE')
  assert.deepEqual([vault.has('ONE'), vault.has('TWO'), vault.has('toString')], [false, true, false])
  await assert.rejects(vault.get('ONE'), /没有保存/)
})

test('密文不能换到另一个名称上，改动会被发现', async (t) => {
  const { vault, file, stored } = await place(t)
  const { entries, ...rest } = stored()
  writeFileSync(file, JSON.stringify({ ...rest, entries: { ...entries, ONE: entries.TWO } }))
  await assert.rejects(vault.get('ONE'), /已损坏/)
  const bytes = Buffer.from(entries.TWO, 'base64')
  bytes[bytes.length - 1] ^= 1
  writeFileSync(file, JSON.stringify({ ...rest, entries: { TWO: bytes.toString('base64') } }))
  await assert.rejects(vault.get('TWO'), /已损坏/)
})

test('主密码：设置、解锁、更改、取消，每次都换新的钥匙', async (t) => {
  const { open, vault, file, keyFile, stored } = await place(t)
  const oldKey = readFileSync(keyFile)
  await assert.rejects(vault.protect('short', undefined), /至少要 8 个字符/)
  await vault.protect('first master', undefined)
  assert.equal(existsSync(keyFile), false)
  await check(vault)
  assert.ok(!readFileSync(file, 'utf8').includes('first master'))

  // 留着旧的钥匙文件也打不开。
  writeFileSync(keyFile, oldKey)
  const next = open()
  assert.equal(next.state().status, 'locked')
  for (const work of [next.get('ONE'), next.set('ONE', 'x')]) await assert.rejects(work, /已锁定/)
  await assert.rejects(next.unlock('wrong master'), /主密码不正确/)
  await assert.rejects(next.unlock(''), /请输入主密码/)
  await next.unlock('first master')
  await check(next)

  // 更改时要输入现在的；另一个已经解锁的进程随之锁定，不会用旧钥匙写入。
  await assert.rejects(next.protect('second master', 'wrong master'), /主密码不正确/)
  const sealed = stored().entries.ONE
  await next.protect('second master', 'first master')
  assert.notEqual(stored().entries.ONE, sealed)
  assert.equal(vault.state().status, 'locked')
  await assert.rejects(vault.set('ONE', 'x'), /已锁定/)
  await assert.rejects(vault.unlock('first master'), /主密码不正确/)
  await check(next)

  await assert.rejects(next.unprotect('first master'), /主密码不正确/)
  await next.unprotect('second master')
  assert.notDeepEqual(readFileSync(keyFile), oldKey)
  await check(open())
  // 同一个字的两种写法相同。
  await next.protect('caf\u00e9 master', undefined)
  await open().unlock('cafe\u0301 master')
})

test('文件损坏或钥匙丢失时不覆盖，清空后可以重新使用', async (t) => {
  const { open, vault, file, keyFile } = await place(t)
  const key = readFileSync(keyFile)
  rmSync(keyFile)
  assert.equal(vault.state().status, 'broken')
  await assert.rejects(vault.set('ONE', 'x'), /丢失或不匹配/)
  assert.equal(existsSync(keyFile), false, '不应另造一个钥匙')
  writeFileSync(keyFile, key)
  await check(vault)

  writeFileSync(file, '{ "version": 1')
  assert.deepEqual([vault.state().status, vault.has('ONE')], ['broken', false])
  await assert.rejects(vault.set('ONE', 'x'), /已损坏/)
  await vault.delete('ONE')
  assert.equal(readFileSync(file, 'utf8'), '{ "version": 1')
  await vault.reset()
  assert.deepEqual([existsSync(file), existsSync(keyFile), vault.state().status], [false, false, 'open'])
  await vault.set('ONE', 'again')
  assert.equal(await open().get('ONE'), 'again')
})

test('从系统转移时，确认能读出后才删除', async (t) => {
  const { open, file } = await place(t)
  const kept = new Map([['OLD', '旧密码'], ['GONE', null], ['ONE', '过时的']])
  const system = {
    names: () => [...kept.keys()],
    get: async (name) => kept.get(name) ?? Promise.reject(new Error('取不出')),
    delete: async (name) => { assert.ok(JSON.parse(readFileSync(file, 'utf8')).entries[name] !== undefined); kept.delete(name) },
  }
  const vault = open(system)
  await Promise.all([vault.moveAll(), vault.moveAll(), vault.get('OLD')])
  assert.deepEqual([...kept.keys()], ['GONE'])
  assert.equal(await vault.get('OLD'), '旧密码')
  await check(vault)
  const { waiting, moving, moveError } = vault.state()
  assert.deepEqual([waiting, moving, moveError], [1, false, '取不出'])
})
