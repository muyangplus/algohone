/**
 * 题目的副本：模型只在副本里改，使用者核对后才写回题目。
 *
 * 副本在数据目录的 `drafts/<指令编号>/work/` 中，目录名与工作台中的相同。开始时记下原文件的大小与修改时间，
 * 写回时用来判断原文件有没有被改过，改过的不覆盖。
 *
 * @module @muyangplus/algohone/api/drafts
 */
import { constants, type Stats } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, utimes } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { DraftChange } from './contract.js'

/** 不复制也不写回的目录：可以重新生成，或者只对这台电脑有用。 */
const SKIPPED = new Set(['__pycache__', 'node_modules', 'data-backup', 'stress'])
/** 检查结果的记录。内容全部写回后一起带回，不用再运行一遍；它们记有文件的摘要，文件不同时自动作废。 */
const RECORDS = ['verify.json', 'validate.json', 'stress.json', 'review.json']
const STATE = '.aho'
/** 复制到副本中的其他记录。发布记录不复制，副本不是发布过的那道题。 */
const SCAFFOLD = 'scaffold.json'

/** 超过这个大小的文件不显示差异，字节。 */
const TEXT_LIMIT = 512 * 1024
/** 一个文件的差异最多显示这么多字符，全部文件合计另有上限。 */
const DIFF_LIMIT = 60_000
const DIFF_TOTAL = 1_500_000
/** 比较的行数之积超过它时，把中间部分整段替换，不再逐行对应。 */
const LCS_LIMIT = 4_000_000
const CONTEXT = 3

/** 一个文件开始时的状态：大小、原文件与副本的修改时间。 */
type Origin = readonly [size: number, original: number, copy: number]

/** 副本中各文件开始时的状态，以相对题目目录的路径为键。 */
export type Origins = Readonly<Record<string, Origin>>

/** 题目目录中的普通文件。符号链接不算，它可能指向题目之外。 */
async function walk(dir: string, folder = ''): Promise<string[]> {
  const entries = await readdir(join(dir, folder), { withFileTypes: true }).catch(() => [])
  const found = await Promise.all(entries.map(async (entry) => {
    if (entry.name.startsWith('.') || SKIPPED.has(entry.name)) return []
    const path = folder === '' ? entry.name : `${folder}/${entry.name}`
    return entry.isDirectory() ? walk(dir, path) : entry.isFile() ? [path] : []
  }))
  return found.flat()
}

/** 复制一道题。@returns 各文件开始时的状态。 */
export async function copyProblem(from: string, to: string): Promise<Origins> {
  const origins: Record<string, Origin> = {}
  const copy = async (path: string): Promise<Stats> => {
    const before = await stat(join(from, path))
    const target = join(to, path)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(join(from, path), target, constants.COPYFILE_FICLONE)
    await utimes(target, before.atime, before.mtime)
    return before
  }
  // 逐个复制：测试数据可能有几百个，同时打开会超过系统的限制。
  for (const path of await walk(from)) {
    const before = await copy(path)
    origins[path] = [before.size, before.mtimeMs, (await stat(join(to, path))).mtimeMs]
  }
  for (const name of [...RECORDS, SCAFFOLD, '.gitignore']) await copy(`${STATE}/${name}`).catch(() => undefined)
  return origins
}

interface Difference {
  readonly path: string
  readonly kind: DraftChange['kind']
  readonly conflict: boolean
}

const statOf = (path: string): Promise<Stats | undefined> => lstat(path).catch(() => undefined)

async function sameContent(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([readFile(a), readFile(b)])
  return left.equals(right)
}

/** 副本与现在的题目有哪些不同。 */
export async function differences(original: string, copy: string, origins: Origins): Promise<Difference[]> {
  const found: Difference[] = []
  const present = new Set(await walk(copy))
  for (const path of [...present].sort(byPath)) {
    const origin = origins[path]
    const now = await stat(join(copy, path))
    if (origin !== undefined && now.size === origin[0] && now.mtimeMs === origin[2]) continue
    const before = await statOf(join(original, path))
    if (before?.isFile() === true && before.size === now.size && await sameContent(join(original, path), join(copy, path))) continue
    const conflict = origin === undefined ? before !== undefined : before?.isFile() !== true || before.size !== origin[0] || before.mtimeMs !== origin[1]
    found.push({ path, kind: origin === undefined ? 'added' : 'changed', conflict })
  }
  for (const [path, origin] of Object.entries(origins)) {
    if (present.has(path)) continue
    const before = await statOf(join(original, path))
    if (before === undefined) continue
    found.push({ path, kind: 'deleted', conflict: before.size !== origin[0] || before.mtimeMs !== origin[1] })
  }
  return found
}

/** 先看题面与程序，数据放在最后。 */
const ORDER = ['problem.md', 'spec.json', 'solution', 'std']
const collator = new Intl.Collator('zh-CN', { numeric: true })

function byPath(a: string, b: string): number {
  const rank = (path: string): number => {
    const top = path.split('/')[0]!
    return top === 'data' || top === 'sample' ? ORDER.length + 1 : ORDER.includes(top) ? ORDER.indexOf(top) : ORDER.length
  }
  return rank(a) - rank(b) || collator.compare(a, b)
}

/** 文件的文字；过大或不是文字时为 undefined，不存在时为空。 */
async function textOf(path: string): Promise<string | undefined> {
  const info = await statOf(path)
  if (info === undefined) return ''
  if (!info.isFile() || info.size > TEXT_LIMIT) return undefined
  const bytes = await readFile(path)
  return bytes.includes(0) ? undefined : bytes.toString('utf8')
}

/** 逐行比较两段文字，写成 unified diff。 */
export function lineDiff(before: string, after: string): { readonly text: string; readonly added: number; readonly removed: number } {
  const split = (text: string): string[] => {
    const lines = text.split('\n')
    if (lines.at(-1) === '') lines.pop()
    return lines
  }
  const [a, b] = [split(before), split(after)]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1
  const [n, m] = [a.length - start - end, b.length - start - end]
  const steps: (readonly [sign: ' ' | '-' | '+', line: string])[] = a.slice(0, start).map((line) => [' ', line] as const)
  const [x, y] = [a.slice(start, start + n), b.slice(start, start + m)]
  if (n * m > LCS_LIMIT) steps.push(...x.map((line) => ['-', line] as const), ...y.map((line) => ['+', line] as const))
  else {
    const width = m + 1
    const table = new Uint32Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
    }
    let [i, j] = [0, 0]
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) {
        steps.push([' ', x[i]!])
        i += 1
        j += 1
      } else if (i < n && (j === m || table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) steps.push(['-', x[i++]!])
      else steps.push(['+', y[j++]!])
    }
  }
  steps.push(...a.slice(a.length - end).map((line) => [' ', line] as const))

  const out: string[] = []
  let [oldLine, newLine, added, removed] = [1, 1, 0, 0]
  let index = 0
  while (index < steps.length) {
    let first = index
    while (first < steps.length && steps[first]![0] === ' ') first += 1
    if (first === steps.length) break
    const from = Math.max(index, first - CONTEXT)
    oldLine += from - index
    newLine += from - index
    // 相隔不远的改动放在一段里。
    let last = first
    for (let at = first; at < steps.length && at - last <= CONTEXT * 2; at += 1) if (steps[at]![0] !== ' ') last = at
    const to = Math.min(steps.length, last + 1 + CONTEXT)
    const part = steps.slice(from, to)
    const [minus, plus] = [part.filter(([sign]) => sign === '-').length, part.filter(([sign]) => sign === '+').length]
    const [oldCount, newCount] = [part.length - plus, part.length - minus]
    out.push(`@@ -${oldCount === 0 ? oldLine - 1 : oldLine},${oldCount} +${newCount === 0 ? newLine - 1 : newLine},${newCount} @@`, ...part.map(([sign, line]) => sign + line))
    added += plus
    removed += minus
    oldLine += oldCount
    newLine += newCount
    index = to
  }
  return { text: out.join('\n'), added, removed }
}

/** 供使用者核对的改动，含逐行差异。 */
export async function describeChanges(problem: string, original: string, copy: string, origins: Origins): Promise<DraftChange[]> {
  let room = DIFF_TOTAL
  const described: DraftChange[] = []
  for (const change of await differences(original, copy, origins)) {
    const [before, after] = await Promise.all([change.kind === 'added' && !change.conflict ? '' : textOf(join(original, change.path)), change.kind === 'deleted' ? '' : textOf(join(copy, change.path))])
    if (before === undefined || after === undefined) {
      described.push({ problem, ...change })
      continue
    }
    const { text, added, removed } = lineDiff(before, after)
    const shown = text.length <= DIFF_LIMIT ? text : `${text.slice(0, DIFF_LIMIT)}\n…`
    const fits = text !== '' && shown.length <= room
    if (fits) room -= shown.length
    described.push({ problem, ...change, lines: { added, removed }, ...(fits ? { diff: shown } : {}) })
  }
  return described
}

/** 目标在题目目录中的真实位置。中间的目录是指向外面的链接时拒绝。 */
async function targetIn(original: string, path: string): Promise<string> {
  const root = await realpath(original)
  let parent = dirname(join(root, path))
  const missing: string[] = []
  while (await statOf(parent) === undefined) {
    missing.push(parent)
    parent = dirname(parent)
  }
  const real = await realpath(parent)
  const inside = relative(root, real)
  if (inside === '..' || inside.startsWith(`..${sep}`) || /^(?:[A-Za-z]:|[\\/])/.test(inside)) throw new Error('所在目录指向题目之外')
  if (missing.length > 0) await mkdir(missing[0]!, { recursive: true })
  return join(root, path)
}

/** 把选中的文件写回题目。@returns 没有写入的文件与原因。 */
export async function writeBack(original: string, copy: string, origins: Origins, paths: readonly string[]): Promise<string[]> {
  const found = new Map((await differences(original, copy, origins)).map((change) => [change.path, change]))
  const failed: string[] = []
  for (const path of paths) {
    const change = found.get(path)
    if (change === undefined) continue
    try {
      if (change.conflict) throw new Error('模型开始以后你改过它，没有覆盖')
      const target = await targetIn(original, path)
      if ((await statOf(target))?.isSymbolicLink() === true) throw new Error('它是一个链接')
      if (change.kind === 'deleted') await rm(target)
      else {
        const temporary = `${target}.${process.pid}.tmp`
        await copyFile(join(copy, path), temporary)
        await rename(temporary, target).catch(async (error: unknown) => {
          await rm(temporary, { force: true })
          throw error
        })
      }
    } catch (error) {
      failed.push(`${path}：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return failed
}

/** 副本与题目已经相同时，带回副本中较新的检查结果。 */
export async function takeRecords(original: string, copy: string): Promise<void> {
  for (const name of RECORDS) {
    const from = join(copy, STATE, name)
    const made = await statOf(from)
    if (made?.isFile() !== true) continue
    const before = await statOf(join(original, STATE, name))
    if (before !== undefined && before.mtimeMs >= made.mtimeMs) continue
    const target = await targetIn(original, `${STATE}/${name}`)
    await copyFile(from, target)
    const ignore = join(dirname(target), '.gitignore')
    if (await statOf(ignore) === undefined) await copyFile(join(copy, STATE, '.gitignore'), ignore).catch(() => undefined)
  }
}
