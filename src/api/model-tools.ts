/**
 * 模型可以用的工具：读写题目副本中的文件，运行算砚自己的检查与评测。没有执行任意命令的工具。
 *
 * 名称与 MCP 服务的工具一致，因为出题规范与面板的指令都这样称呼它们。
 *
 * @module @muyangplus/algohone/api/model-tools
 */
import { lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { ActionOutcome, PresetDetail, ProposalKind, WorkbenchAction } from './contract.js'
import type { ToolSpec } from './model-client.js'
import { PROPOSAL_FORMATS, ProposalError, proposalText } from './proposals.js'

/** 一次最多读取的字符数，以及命令输出保留的长度。 */
const READ_LIMIT = 30_000
const OUTPUT_LIMIT = 6_000
/** 写入一个文件的上限，字符。更大的数据由生成器产生。 */
const WRITE_LIMIT = 1_000_000
/** 大于它的文件不整个读进来，字节。 */
const FILE_LIMIT = 16 * 1024 * 1024
const LISTED = 300

/** 工具执行失败，说明给模型看。 */
export class ToolError extends Error {}

/** 可以运行的脚本：一句说明与参数。 */
const SCRIPTS = {
  solution: { about: '把标程写入题解的参考代码一节，再检查题解', file: ['tools', 'check_solution.py'], args: (dir: string) => [dir, '--write-code'] },
  statement: { about: '检查题面的写法，例如全角括号与答案提示', file: ['generator', 'check_statement_style.py'], args: (dir: string) => [dir] },
  wording: { about: '检查题面、题解与 spec.json 中脱离上下文的表述，即 blind_review.py', file: ['generator', 'blind_review.py'], args: (dir: string) => ['--problem', dir] },
  samples: { about: '把 sample/ 打包成附件，并更新题面中的引用', file: ['generator', 'package_samples.py'], args: (dir: string) => ['--problems', dir] },
} as const

/** 工具要用到的环境。 */
export interface Workspace {
  /** 副本所在的目录。 */
  readonly root: string
  /** 可以使用的题目，相对 {@link root}。 */
  readonly problems: readonly string[]
  /** 这些题目在工作台中的绝对路径，与 {@link problems} 一一对应；指令里用的是它们。 */
  readonly originals: readonly string[]
  readonly skillDir: string
  /** 在副本上执行一项操作。 */
  readonly act: (action: WorkbenchAction) => Promise<ActionOutcome>
  readonly script: (file: readonly string[], args: readonly string[]) => Promise<ActionOutcome>
  readonly preset: (id?: string) => Promise<PresetDetail>
  readonly summary: (preset: PresetDetail) => object
  readonly topics: (preset: PresetDetail) => readonly string[]
  readonly propose: (input: { readonly kind: unknown; readonly items: unknown; readonly note?: unknown }) => Promise<{ readonly kept: number; readonly same: number }>
}

type Input = Readonly<Record<string, unknown>>

interface Tool {
  readonly description: string
  readonly properties: Readonly<Record<string, object>>
  readonly required: readonly string[]
  /** 正在做什么，几个字，显示在面板上。 */
  readonly step: (input: Input) => string
  readonly run: (input: Input, workspace: Workspace) => Promise<string>
}

const DIR = { type: 'string', description: '题目目录，只有一道题时可以不写' }
const text = (description: string): object => ({ type: 'string', description })

const shown = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 60) : '')

function stringOf(input: Input, name: string, fallback?: string): string {
  const value = input[name] ?? fallback
  if (typeof value !== 'string') throw new ToolError(`缺少参数 ${name}，应为字符串`)
  return value
}

/** 找出参数指的是哪道题，返回相对副本根目录的路径。 */
function problemOf(input: Input, { problems, originals }: Workspace): string {
  const { dir } = input
  if (dir === undefined || dir === '') {
    if (problems.length === 1) return problems[0]!
    throw new ToolError(`请用 dir 指明题目，可用：${problems.join('、')}`)
  }
  const wanted = typeof dir === 'string' ? dir.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '') : ''
  const index = problems.findIndex((name, at) => name === wanted || originals[at]!.replaceAll('\\', '/') === wanted)
  if (index < 0) throw new ToolError(`没有题目 ${String(dir)}，可用：${problems.join('、')}`)
  return problems[index]!
}

/** 副本中一个文件的绝对路径。模型的程序可能建立链接，所以还要核对真实位置。 */
async function fileOf(input: Input, workspace: Workspace, name = 'path'): Promise<{ readonly file: string; readonly path: string }> {
  const dir = join(workspace.root, problemOf(input, workspace))
  const file = resolve(dir, stringOf(input, name))
  const path = relative(dir, file).split(sep).join('/')
  if (path === '' || path.startsWith('..') || /^[A-Za-z]:/.test(path)) throw new ToolError('路径应当相对题目目录，并且在题目目录之内')
  if (path.split('/').some((part) => part.startsWith('.'))) throw new ToolError('不能读写以点开头的文件与目录')
  let parent = file
  while (await lstat(parent).catch(() => undefined) === undefined) parent = dirname(parent)
  const inside = relative(await realpath(dir), await realpath(parent).catch(() => '/'))
  if (inside === '..' || inside.startsWith(`..${sep}`) || resolve(inside) === inside) throw new ToolError('这个路径指向题目之外')
  return { file, path }
}

async function readText(file: string, path: string): Promise<string> {
  const info = await stat(file).catch(() => undefined)
  if (info?.isFile() !== true) throw new ToolError(`没有文件 ${path}`)
  if (info.size > FILE_LIMIT) throw new ToolError(`${path} 有 ${info.size} 字节，过大，不能读取`)
  const bytes = await readFile(file)
  if (bytes.includes(0)) throw new ToolError(`${path} 不是文字文件`)
  return bytes.toString('utf8')
}

async function save(file: string, path: string, content: string): Promise<string> {
  if (content.length > WRITE_LIMIT) throw new ToolError('内容过长，大数据请写进生成器，再用 algohone_generate 生成')
  if (path === 'spec.json') {
    try {
      JSON.parse(content)
    } catch (error) {
      throw new ToolError(`没有写入：spec.json 不是正确的 JSON，${(error as Error).message}`)
    }
  }
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content, 'utf8')
  return `已写入 ${path}，${content.split('\n').length} 行`
}

const tail = (value: string): string => {
  const trimmed = value.trim()
  return trimmed.length <= OUTPUT_LIMIT ? trimmed : `…（已省略前 ${trimmed.length - OUTPUT_LIMIT} 字符）\n${trimmed.slice(-OUTPUT_LIMIT)}`
}

const outcomeText = ({ ok, message, command }: ActionOutcome): string =>
  [ok ? message : `没有成功：${message}`, tail(command?.stdout ?? ''), tail(command?.stderr ?? '')].filter((part) => part !== '').join('\n\n')

/** 对一道题运行一项操作。 */
function operation(description: string, step: string, make: (dir: string, input: Input) => WorkbenchAction, properties: Readonly<Record<string, object>> = {}): Tool {
  return {
    description, properties: { dir: DIR, ...properties }, required: [], step: () => step,
    run: async (input, workspace) => outcomeText(await workspace.act(make(problemOf(input, workspace), input))),
  }
}

const optional = (input: Input, name: string): Readonly<Record<string, unknown>> => (input[name] === undefined || input[name] === '' ? {} : { [name]: input[name] })

const TOOLS: Readonly<Record<string, Tool>> = {
  algohone_guide: {
    description: '读取出题流程与规范。写题、改题前先不带参数调用，按返回的流程做；流程中提到的规范文件再按路径读取。',
    properties: { file: text('文档路径，相对技能目录，例如 specs/solution-style.md；不写时为出题流程') }, required: [],
    step: (input) => `阅读规范${input.file === undefined ? '' : ` ${shown(input.file)}`}`,
    run: async (input, { skillDir }) => {
      const file = stringOf(input, 'file', 'SKILL.md')
      const [root, path] = await Promise.all([realpath(skillDir), realpath(resolve(skillDir, file)).catch(() => undefined)])
      if (path === undefined || !path.startsWith(root + sep) || !/\.(?:md|ya?ml|json|py|cpp)$/.test(path)) throw new ToolError(`技能中没有可以读取的文档 ${file}`)
      return readFile(path, 'utf8')
    },
  },
  algohone_preset: {
    description: '查看模板预设：计分与读写的默认值、题面与题解模板、代码模板、出题要求、难度等级，以及可以使用的知识点。写新内容前先看。',
    properties: { preset: text('预设 id，不写时为正在使用的预设') }, required: [],
    step: () => '查看模板预设',
    run: async (input, { preset, summary, topics }) => {
      const detail = await preset(input.preset === undefined ? undefined : stringOf(input, 'preset'))
      const { codeTemplate: _, editorialTemplate: _e, statementTemplate: _s, requirements: _r, misleadingTemplate: _m, ...facts } = summary(detail) as Record<string, unknown>
      const { code, editorial, statement, requirements, misleading } = detail.texts
      return JSON.stringify({ ...facts, requirements: requirements.text, statementTemplate: statement.text, editorialTemplate: editorial.text, codeTemplate: code.text, misleadingPrompt: misleading.text, topics: topics(detail) }, null, 1)
    },
  },
  list_files: {
    description: '列出题目目录中的文件与大小。',
    properties: { dir: DIR }, required: [], step: () => '查看文件',
    run: async (input, workspace) => {
      const dir = join(workspace.root, problemOf(input, workspace))
      const lines: string[] = []
      const walk = async (folder: string): Promise<void> => {
        for (const entry of (await readdir(join(dir, folder), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
          if (entry.name.startsWith('.') || entry.name === '__pycache__') continue
          const path = folder === '' ? entry.name : `${folder}/${entry.name}`
          if (entry.isDirectory()) await walk(path)
          else if (entry.isFile()) lines.push(`${path}  ${(await stat(join(dir, path))).size} 字节`)
        }
      }
      await walk('')
      return lines.length <= LISTED ? lines.join('\n') : `${lines.slice(0, LISTED).join('\n')}\n…共 ${lines.length} 个文件`
    },
  },
  read_file: {
    description: `读取题目中的一个文字文件，一次最多 ${READ_LIMIT} 个字符。`,
    properties: { dir: DIR, path: text('相对题目目录的路径'), offset: { type: 'integer', description: '从第几个字符开始，默认 0' } }, required: ['path'],
    step: (input) => `阅读 ${shown(input.path)}`,
    run: async (input, workspace) => {
      const { file, path } = await fileOf(input, workspace)
      const content = await readText(file, path)
      const start = Math.max(0, Math.trunc(Number(input.offset ?? 0)) || 0)
      const part = content.slice(start, start + READ_LIMIT)
      if (content === '') return '（空文件）'
      return start + part.length >= content.length ? part : `${part}\n…（共 ${content.length} 个字符，继续读取时 offset 填 ${start + part.length}）`
    },
  },
  write_file: {
    description: '新建或整个替换题目中的一个文件。只改几处时用 edit_file。',
    properties: { dir: DIR, path: text('相对题目目录的路径'), content: text('文件的全部内容') }, required: ['path', 'content'],
    step: (input) => `编写 ${shown(input.path)}`,
    run: async (input, workspace) => {
      const { file, path } = await fileOf(input, workspace)
      return save(file, path, stringOf(input, 'content'))
    },
  },
  edit_file: {
    description: '把文件中的一段文字换成另一段。old 要与文件完全一致，并且只出现一次。',
    properties: { dir: DIR, path: text('相对题目目录的路径'), old: text('原来的文字'), new: text('新的文字') }, required: ['path', 'old', 'new'],
    step: (input) => `修改 ${shown(input.path)}`,
    run: async (input, workspace) => {
      const { file, path } = await fileOf(input, workspace)
      const [before, after, content] = [stringOf(input, 'old'), stringOf(input, 'new'), await readText(file, path)]
      const count = before === '' ? 0 : content.split(before).length - 1
      if (count !== 1) throw new ToolError(count === 0 ? '文件中没有这段文字，请先读取文件' : `这段文字出现了 ${count} 次，请写长一些`)
      // 用函数，因为替换文字中的 $ 有特殊含义。
      return save(file, path, content.replace(before, () => after))
    },
  },
  delete_file: {
    description: '删除题目中的一个文件。',
    properties: { dir: DIR, path: text('相对题目目录的路径') }, required: ['path'],
    step: (input) => `删除 ${shown(input.path)}`,
    run: async (input, workspace) => {
      const { file, path } = await fileOf(input, workspace)
      if (path === 'spec.json') throw new ToolError('不能删除 spec.json')
      if ((await lstat(file).catch(() => undefined))?.isFile() !== true) throw new ToolError(`没有文件 ${path}`)
      await rm(file)
      return `已删除 ${path}`
    },
  },
  algohone_check: operation('检查题目：题面、标程、数据、样例与 spec.json 是否齐全一致，各项结果是否过期。', '检查题目', (dir) => ({ kind: 'check', dir })),
  algohone_judge: operation('用 data/ 逐点评测一份源码，返回每个测试点的结果与总分。', '评测', (dir, input) => ({ kind: 'judge', dir, ...optional(input, 'source') }),
    { source: text('源码，相对题目目录，不写时为标程') }),
  algohone_verify: operation('一键验题：运行标程、暴力解法与全部错误解法，核对预期结果与得分上限。可能需要几分钟。', '验题', (dir) => ({ kind: 'verify', dir })),
  algohone_validate: operation('用 validator.cpp 检查 data/ 与 sample/ 中每个输入的格式和范围。', '校验数据', (dir) => ({ kind: 'validate', dir })),
  algohone_stress: operation('对拍：用 generator/gen_small.py 随机生成小数据，比较一份源码与暴力解法。', '对拍',
    (dir, input) => ({ kind: 'stress', dir, ...optional(input, 'source'), ...(input.rounds === undefined ? {} : { rounds: Number(input.rounds) }) }),
    { source: text('源码，相对题目目录，不写时为标程'), rounds: { type: 'integer', description: '轮数，默认 10000' } }),
  algohone_generate: operation('重造数据：运行 generator/ 中的生成器生成 data/ 的全部输入，校验后用标程生成答案。', '重造数据',
    (dir, input) => ({ kind: 'generate', dir, answersOnly: input.answersOnly === true }), { answersOnly: { type: 'boolean', description: '为 true 时保留现有输入，只用标程重算答案' } }),
  algohone_run: {
    description: '用题目中的一个输入文件运行一份源码，可以把输出存成文件，例如生成样例答案。',
    properties: { dir: DIR, input: text('输入文件，例如 sample/1.in'), source: text('源码，不写时为标程'), output: text('把输出存到这个文件，例如 sample/1.out；不写时只显示') }, required: ['input'],
    step: (input) => `运行程序，输入 ${shown(input.input)}`,
    run: async (input, workspace) => {
      const args = [join(workspace.root, problemOf(input, workspace)), '--input', (await fileOf(input, workspace, 'input')).path]
      for (const name of ['source', 'output']) if (input[name] !== undefined && input[name] !== '') args.push(`--${name}`, (await fileOf(input, workspace, name)).path)
      return outcomeText(await workspace.script(['generator', 'run_once.py'], args))
    },
  },
  algohone_script: {
    description: `运行规范中要求的检查脚本。${Object.entries(SCRIPTS).map(([name, { about }]) => `${name}：${about}`).join('；')}。`,
    properties: { dir: DIR, name: { type: 'string', enum: Object.keys(SCRIPTS) } }, required: ['name'],
    step: (input) => (input.name === 'solution' ? '检查题解' : input.name === 'samples' ? '打包样例' : '检查题面'),
    run: async (input, workspace) => {
      const name = stringOf(input, 'name')
      if (!Object.hasOwn(SCRIPTS, name)) throw new ToolError(`没有这个脚本，可用：${Object.keys(SCRIPTS).join('、')}`)
      const { file, args } = SCRIPTS[name as keyof typeof SCRIPTS]
      return outcomeText(await workspace.script(file, args(join(workspace.root, problemOf(input, workspace)))))
    },
  },
  algohone_similar: operation('检查 similar.txt（抽象后的题意）是否带出未公开的题面。只在本机检查，不联网。', '检查查重文字', (dir) => ({ kind: 'similar', dir })),
  algohone_review: {
    description: '题目审查，指令要求时才用。先只传 items 取得审查要求，审查后再传 report 保存。不能做盲审（blind）。',
    properties: {
      dir: DIR, items: { type: 'array', items: { type: 'string', enum: ['statement', 'difficulty', 'mistakes', 'idea', 'scores', 'limits'] }, description: '审查哪几项' },
      report: { type: 'object', description: '审查报告，以审查项为键，格式见审查要求' },
    }, required: [], step: () => '审查题目',
    run: async (input, workspace) => {
      if (Array.isArray(input.items) && input.items.includes('blind')) throw new ToolError('盲审要交给没有看过这道题的人或 agent，这里不能做')
      const { ok, message, command } = await workspace.act({ kind: 'review', dir: problemOf(input, workspace), ...optional(input, 'items'), ...optional(input, 'report') })
      // 审查要求较长，不能截断。
      return [command?.stdout ?? '', command?.stderr ?? '', ok ? message : `没有成功：${message}`].map((part) => part.trim()).filter((part) => part !== '').join('\n\n')
    },
  },
  algohone_propose: {
    description: `提交修改建议，使用者在面板中确认后才写入。指令要求提交建议时使用。kind 与 items 的写法：\n${Object.entries(PROPOSAL_FORMATS).map(([kind, format]) => `${kind}：${format}`).join('\n')}`,
    properties: {
      kind: { type: 'string', enum: Object.keys(PROPOSAL_FORMATS) as ProposalKind[] }, items: { type: 'array', items: { type: 'object' }, description: '全部建议' },
      note: text('对这批建议的说明'),
    }, required: ['kind', 'items'], step: () => '提交建议',
    run: async ({ kind, items, note }, workspace) => {
      const known = Array.isArray(items) ? items.map((item: unknown) => {
        const entry = typeof item === 'object' && item !== null ? item as Input : {}
        return entry.dir === undefined ? item : { ...entry, dir: workspace.originals[workspace.problems.indexOf(problemOf(entry, workspace))] }
      }) : items
      return proposalText(await workspace.propose({ kind, items: known, ...(note === undefined ? {} : { note }) }))
    },
  },
}

/** 发给模型的工具说明。 */
export const TOOL_SPECS: readonly ToolSpec[] = Object.entries(TOOLS).map(([name, { description, properties, required }]) => ({
  name, description, parameters: { type: 'object', properties, required, additionalProperties: false },
}))

/** 这次调用在做什么，显示给使用者。 */
export function toolStep(name: string, input: Input): string {
  return Object.hasOwn(TOOLS, name) ? TOOLS[name]!.step(input) : '处理中'
}

/** 执行一次工具调用。参数不对、文件不存在等情况以文字告诉模型，由它改正。 */
export async function runTool(name: string, input: Input, workspace: Workspace, expected: (error: unknown) => boolean): Promise<string> {
  if (!Object.hasOwn(TOOLS, name)) return `没有工具 ${name}，可用：${Object.keys(TOOLS).join('、')}`
  try {
    return await TOOLS[name]!.run(input, workspace)
  } catch (error) {
    if (!(error instanceof ToolError || error instanceof ProposalError || expected(error))) console.error('[algohone] model tool failed', name, error)
    return `没有成功：${error instanceof Error ? error.message : String(error)}`
  }
}
