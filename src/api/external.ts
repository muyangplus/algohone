/**
 * 对外接口：`algohone api <名称>`，供其他程序调用。请求与回答都是 JSON，格式见 `docs/api.md`。
 *
 * 这里的名称与字段承诺保持稳定：可以增加，不能改名、删除或改变含义；不得不改时把 {@link API_VERSION} 加一。
 * 面板自己的 HTTP 接口没有这个承诺，所以要在这里逐个字段转换，不能直接返回内部的对象。
 *
 * 写到 OJ 的操作分两步：不带确认码时只预演，并给出确认码；带上它才执行。确认码只能用一次，
 * 请求、本地题目或线上内容与预演时不同就不执行，改为给出新的预演。本地难以撤销的操作也是如此。
 *
 * 给出访问令牌时，只能做令牌允许的事，并留下记录，见 `access.ts`；面板的动作怎样开放见 `actions.ts`。
 *
 * @module @muyangplus/algohone/api/external
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { ApiTokens, isExpired, isForRoot, SCOPES, type ApiToken, type Scope } from './access.js'
import { ACTIONS, needsConfirm, openAction, scopesOf, type OpenAction } from './actions.js'
import { CONTEST_RULES, OJ_LABELS, hasTeams, placeName, type ActionOutcome, type CommandResult, type ContestEntry, type ContestRule, type OjProfile, type ProblemEntry, type ProblemPublication, type PublishJob, type TeamRef, type WorkbenchAction, type WorkbenchState } from './contract.js'
import { listProblemFiles } from './files.js'
import { isReady, nextContestId, topicResolver } from './pick.js'
import { listNames } from './progress.js'
import { ProposalError, proposalText } from './proposals.js'
import { BadRequestError, type WorkbenchService } from './service.js'

/** 对外接口的版本。只有不兼容的改动才加一。 */
export const API_VERSION = 1

/** 一次调用没有成功的原因，供程序判断；给人看的说明在 `message`。 */
export type ApiError = 'usage' | 'login' | 'blocked' | 'changed' | 'needs-accept' | 'failed' | 'token' | 'token-expired' | 'forbidden' | 'scope'

export interface ApiAnswer {
  readonly api: number
  readonly ok: boolean
  readonly error?: ApiError
  readonly message: string
  readonly [field: string]: unknown
}

type JsonRecord = Record<string, unknown>
type Result = { readonly ok?: boolean; readonly error?: ApiError; readonly message?: string } & JsonRecord

/** 预演后多久之内可以确认。 */
const CONFIRM_MS = 60 * 60_000
const POLL_MS = 100

class ApiFailure extends Error {
  constructor(readonly code: ApiError, message: string) {
    super(message)
  }
}

const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value)
const usage = (message: string): ApiFailure => new ApiFailure('usage', message)

// ── 读取请求 ────────────────────────────────────────────────────────────────

/** 多余的字段多半是写错了名称，对会写到 OJ 的操作尤其危险，所以一律拒绝。 */
function onlyFields(request: JsonRecord, allowed: readonly string[]): void {
  const unknown = Object.keys(request).filter((key) => !allowed.includes(key))
  if (unknown.length > 0) throw usage(`不认识的字段：${unknown.join('、')}，可用：${allowed.join('、') || '无'}`)
}

function text(request: JsonRecord, field: string): string {
  const value = request[field]
  if (typeof value !== 'string' || value.trim() === '') throw usage(`缺少字段或类型错误：${field}`)
  return value.trim()
}

function texts(request: JsonRecord, field: string): string[] | undefined {
  const value = request[field]
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0 || !value.every((entry) => typeof entry === 'string' && entry.trim() !== '')) throw usage(`${field} 应为不为空的字符串数组`)
  return value as string[]
}

function flag(request: JsonRecord, field: string): boolean {
  const value = request[field]
  if (value !== undefined && typeof value !== 'boolean') throw usage(`${field} 应为 true 或 false`)
  return value === true
}

// ── 题目资料 ────────────────────────────────────────────────────────────────

const LANGUAGES: Readonly<Record<string, string>> = { '.cpp': 'cpp', '.c': 'c', '.java': 'java', '.py': 'python', '.kt': 'kotlin' }
const languageOf = (source: string): string | undefined => LANGUAGES[posix.extname(source)]
const EXPECTED: Readonly<Record<string, readonly string[]>> = { std: ['AC'], brute: ['AC', 'TLE', 'MLE'], wrong: ['WA', 'TLE', 'MLE', 'OLE'] }
const ROLES = Object.keys(EXPECTED)

/** 题目的全部解法，规则与 `generator/solutions.py` 一致；写错的项略过，由检查题目报告。 */
function solutionsOf(dir: string, spec: JsonRecord): JsonRecord[] {
  const guess = (source: string): string => (source.startsWith('std/') ? 'std' : posix.basename(source).startsWith('brute') ? 'brute' : 'wrong')
  const isSource = (source: string): boolean => languageOf(source) !== undefined && statSync(join(dir, source), { throwIfNoEntry: false })?.isFile() === true
  const entry = (source: string, { role = guess(source), expect, score, kind }: JsonRecord = {}): JsonRecord => ({
    path: source, role, language: languageOf(source),
    expect: expect === undefined ? EXPECTED[kind === 'close' ? 'brute' : role as string] : Array.isArray(expect) ? expect : [expect],
    ...(score === undefined ? {} : { score: Array.isArray(score) ? score : [score, score] }),
    ...(kind === undefined ? {} : { kind }),
  })
  const found = new Map<string, JsonRecord>()
  for (const source of [...listNames(join(dir, 'std')).map((name) => `std/${name}`), ...listNames(dir).filter((name) => /^(?:brute|wrong)/.test(name))]) {
    if (source !== 'std/std_lemon.cpp' && isSource(source)) found.set(source, entry(source))
  }
  for (const declared of Array.isArray(spec.solutions) ? spec.solutions : []) {
    if (!isRecord(declared) || typeof declared.source !== 'string') continue
    const source = posix.normalize(declared.source.trim().replace(/\\/g, '/'))
    if (posix.isAbsolute(source) || source.startsWith('../') || source.includes(':') || !isSource(source)) continue
    if (declared.role !== undefined && !ROLES.includes(declared.role as string)) continue
    found.set(source, entry(source, declared))
  }
  const rank = (one: JsonRecord): number => ROLES.indexOf(one.role as string) * 2 + (one.role === 'std' && !/^std\/std\.\w+$/.test(one.path as string) ? 1 : 0)
  const languages = Object.values(LANGUAGES)
  return [...found.values()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? languages.indexOf(a.language as string) - languages.indexOf(b.language as string) : 0) || ((a.path as string) < (b.path as string) ? -1 : 1))
}

async function readSpec(dir: string): Promise<JsonRecord> {
  try {
    const spec: unknown = JSON.parse(await readFile(join(dir, 'spec.json'), 'utf8'))
    return isRecord(spec) ? spec : {}
  } catch {
    return {}
  }
}

/** 题目中一个文本文件的全文；没有时为 null。指向题目目录之外的链接不读。 */
async function contentOf(dir: string, path: string): Promise<string | null> {
  try {
    const [root, file] = await Promise.all([realpath(dir), realpath(join(dir, path))])
    const inside = relative(root, file)
    return inside.startsWith('..') || isAbsolute(inside) ? null : await readFile(file, 'utf8')
  } catch {
    return null
  }
}

const placeOf = (team: TeamRef | undefined): { readonly id: number | string; readonly name: string } | null => (team === undefined ? null : { id: team.id, name: team.name })

function publicationOf({ profileId, base, team, pid, at, stale }: ProblemPublication, profiles: readonly OjProfile[]): JsonRecord {
  const profile = profiles.find((entry) => entry.id === profileId && entry.base === base)
  return { connection: profileId, oj: profile?.kind ?? null, base, place: placeOf(team), pid, at: at ?? null, outdated: stale }
}

const planOf = ({ id, title, problems, updatedAt }: ContestEntry): JsonRecord => ({ id, title, problems, updatedAt })

/** 脚本输出的全文，只给人看。 */
const outputOf = (command: CommandResult | undefined): string => [command?.stdout ?? '', command?.stderr ?? ''].map((part) => part.trim()).filter((part) => part !== '').join('\n')

// ── 确认码 ──────────────────────────────────────────────────────────────────

/** 保存在数据目录的 `cache/confirm/`，每个文件一个。 */
class Confirmations {
  private readonly dir: string

  constructor(homeDir: string) {
    this.dir = join(homeDir, 'cache', 'confirm')
  }

  issue(digest: string): string {
    mkdirSync(this.dir, { recursive: true })
    for (const name of readdirSync(this.dir)) {
      const file = join(this.dir, name)
      if (Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) > CONFIRM_MS) rmSync(file, { force: true })
    }
    const code = randomBytes(8).toString('hex')
    writeFileSync(join(this.dir, code), digest, { mode: 0o600 })
    return code
  }

  /** 取出并作废一个确认码。同时用同一个码调用两次时只有一次能取到。 */
  take(code: string): string | undefined {
    if (!/^[0-9a-f]{16}$/.test(code)) return undefined
    const file = join(this.dir, code)
    try {
      const fresh = Date.now() - statSync(file).mtimeMs <= CONFIRM_MS
      const digest = readFileSync(file, 'utf8')
      rmSync(file)
      return fresh ? digest : undefined
    } catch {
      return undefined
    }
  }
}

/** 一次预演：给调用方看的内容，以及确认时必须相同的部分。 */
interface Preview {
  readonly shown: JsonRecord
  readonly bound: unknown
  readonly blocked?: string
  /** 还要在请求的 `accept` 中写明的事项。 */
  readonly needs?: readonly string[]
  /** 已经与线上一致，不用执行。 */
  readonly nothing?: boolean
  readonly execute: () => Promise<Result>
}

// ── 接口 ────────────────────────────────────────────────────────────────────

const PUBLISH_FIELDS = ['connection', 'place', 'problems', 'contest', 'accept', 'confirm', 'login'] as const
const CONTEST_FIELDS = ['connection', 'place', 'contest', 'start', 'hours', 'rule', 'pids', 'groups', 'confirm', 'login'] as const

class ExternalApi {
  private readonly confirmations: Confirmations

  /** @param operation - 接口名称，与令牌一起记入确认码，使它不能用于别的操作或令牌。 */
  constructor(private readonly service: WorkbenchService, private readonly operation: string, private readonly request: JsonRecord, private readonly token: ApiToken | undefined) {
    this.confirmations = new Confirmations(service.homeDir)
  }

  async info(): Promise<Result> {
    onlyFields(this.request, [])
    const { token } = this
    return {
      version: await this.service.version(), root: this.service.rootDir,
      operations: Object.keys(OPERATIONS).filter((name) => token === undefined || OPERATIONS[name]!.scopes({}).every((scope) => token.scopes.includes(scope))),
      token: token === undefined ? null : {
        id: token.id, name: token.name, scopes: token.scopes, root: token.root, expiresAt: token.expiresAt ?? null,
        // 与其他程序的令牌接口同名的两个字段，时间写到秒。原来的字段保留。
        permissions: token.scopes, expires_at: token.expiresAt?.replace(/\.\d+Z$/, 'Z') ?? null,
      },
    }
  }

  async topics(): Promise<Result> {
    onlyFields(this.request, ['preset'])
    const { id, name, levels, groups, topics } = await this.service.preset(this.request.preset === undefined ? undefined : text(this.request, 'preset'))
    return {
      preset: { id, name },
      levels: levels.map((level) => ({ name: level.name, min: level.min, max: level.max })),
      groups: groups.map((group) => ({ id: group.id, name: group.name })),
      topics: topics.map((topic) => ({ id: topic.id, name: topic.name, aliases: topic.aliases, group: topic.group, difficulty: topic.difficulty, included: topic.included, custom: topic.custom })),
    }
  }

  async problems(): Promise<Result> {
    onlyFields(this.request, ['problems', 'content'])
    const content = flag(this.request, 'content')
    const state = await this.service.state()
    const chosen = this.request.problems === undefined ? state.problems : this.find(state, texts(this.request, 'problems')!)
    const resolveTopic = topicResolver((await this.service.preset()).topics)
    return { problems: await Promise.all(chosen.map((problem) => this.describe(problem, state, resolveTopic, content))) }
  }

  private async describe({ name, path, badges, stages, verified, publications }: ProblemEntry, state: WorkbenchState, resolveTopic: (tag: string) => string, content: boolean): Promise<JsonRecord> {
    const spec = await readSpec(path)
    const solutions = solutionsOf(path, spec)
    const file = (present: boolean, target: string): string | null => (present ? target : null)
    const pid = ['string', 'number'].includes(typeof spec.pid) ? String(spec.pid).trim() : ''
    const problem = {
      dir: name, path, title: badges.title ?? null, pid: pid || null,
      difficulty: badges.difficulty ?? null, tags: badges.tags, topics: [...new Set(badges.tags.map(resolveTopic))],
      // 与按条件选题的要求相同。
      ready: isReady({ stages }),
      verified,
      statement: file(badges.hasProblemMd, 'problem.md'),
      editorial: file(badges.hasSolution, 'solution/solution.md'),
      solutions,
      publications: publications.map((entry) => publicationOf(entry, state.oj.profiles)),
      contests: state.contests.filter((contest) => contest.problems.includes(name)).map((contest) => contest.id),
    }
    if (!content) return problem
    return {
      ...problem,
      statementText: problem.statement === null ? null : await contentOf(path, problem.statement),
      editorialText: problem.editorial === null ? null : await contentOf(path, problem.editorial),
      solutions: await Promise.all(solutions.map(async (solution) => ({ ...solution, code: await contentOf(path, solution.path as string) }))),
    }
  }

  async contests(): Promise<Result> {
    onlyFields(this.request, [])
    return { contests: (await this.service.state()).contests.map(planOf) }
  }

  async connections(): Promise<Result> {
    onlyFields(this.request, [])
    const { oj, credentials } = await this.service.state()
    return {
      connections: oj.profiles.map(({ id, name, kind, base, user }) => ({
        id, name: name || id, oj: kind, base, user, active: id === oj.activeProfileId,
        signedIn: credentials[id]?.configured === true, rules: CONTEST_RULES[kind], places: hasTeams(kind) || kind === 'syncoj',
      })),
    }
  }

  async places(): Promise<Result> {
    onlyFields(this.request, ['connection', 'login'])
    const profile = await this.connect()
    if (profile.kind === 'syncoj') {
      const { ok, message, contests = [] } = await this.service.act({ kind: 'syncoj-contests', id: profile.id })
      return ok ? { places: contests.map(({ id, name, status }) => ({ id, name, status })) } : { ok, message }
    }
    if (!hasTeams(profile.kind)) return { places: [] }
    const { ok, message, teams = [] } = await this.service.act({ kind: 'oj-teams', id: profile.id })
    return ok ? { places: teams.map(({ id, name }) => ({ id, name })) } : { ok, message }
  }

  publish(): Promise<Result> {
    onlyFields(this.request, PUBLISH_FIELDS)
    return this.confirmed(async () => {
      const contest = this.request.contest === undefined ? undefined : text(this.request, 'contest')
      const given = texts(this.request, 'problems')
      if ((contest === undefined) === (given === undefined)) throw usage('problems 与 contest 要写一个，且只能写一个')
      const profile = await this.connect()
      const state = await this.service.state()
      const plan = contest === undefined ? undefined : this.findContest(state, contest)
      const problems = this.find(state, plan?.problems ?? given!)
      if (problems.length === 0) throw usage(`比赛计划中没有题目：${contest}`)
      const contents = await Promise.all(problems.map(({ path }) => localDigest(path)))
      return profile.kind === 'syncoj' ? this.previewSyncoj(profile, problems, plan, contents) : this.previewPublish(profile, problems, contents)
    })
  }

  private async previewPublish(profile: OjProfile, problems: readonly ProblemEntry[], contents: readonly string[]): Promise<Preview> {
    if (this.request.accept !== undefined) throw usage('accept 只用于算衡')
    const team = await this.team(profile)
    const place = { profileId: profile.id, ...(team === undefined ? {} : { team }) }
    const plan = await this.batch({ kind: 'batch-publish-plan', dirs: problems.map(({ name }) => name), ...place })
    const items = plan.map(({ name, status, message, plan: change }) => ({
      problem: name, change: status === 'failed' || change === undefined ? 'blocked' : change.change, pid: change?.pid || null, message,
      changes: change?.changes ?? [], warnings: change?.warnings ?? [],
    }))
    const blocked = items.filter((item) => item.change === 'blocked')
    const wanted = plan.filter((item) => item.plan !== undefined && item.plan.change !== 'same')
    return {
      shown: { connection: profile.id, place: placeOf(team), items },
      bound: [contents, plan.map(({ name, plan: change }) => [name, change?.change, change?.pid, change?.expect])],
      ...(blocked.length === 0 ? {} : { blocked: `${blocked.length} 道题不能发布：${blocked.map((item) => `${item.problem}（${item.message}）`).join('；')}` }),
      nothing: wanted.length === 0,
      execute: async () => {
        const done = await this.batch({
          kind: 'batch-publish', ...place,
          items: wanted.map(({ name, plan: change }) => ({ dir: name, pid: change!.pid, ...(change!.expect === undefined ? {} : { expect: change!.expect }) })),
        })
        const after = (await this.service.problems()).map((problem) => [problem.name, problem.publications.find((entry) => entry.profileId === profile.id && entry.base === profile.base && entry.team?.id === team?.id)?.pid] as const)
        const pids = new Map(after)
        const results = items.map(({ problem, change, pid, message }) => {
          const result = done.find((item) => item.name === problem)
          if (result === undefined) return { problem, change, status: 'same', pid, message }
          const status = result.status === 'ok' ? 'ok' : result.status === 'failed' ? 'failed' : 'not-run'
          return { problem, change, status, pid: (status === 'ok' ? pids.get(problem) : undefined) || pid, message: result.message || '没有执行' }
        })
        const failed = results.filter(({ status }) => status === 'failed' || status === 'not-run')
        return {
          ok: failed.length === 0, connection: profile.id, place: placeOf(team), items: results,
          message: failed.length === 0 ? `已发布到 ${placeName(profile, team)}` : `${failed.length} 道题没有发布成功：${failed.map((item) => `${item.problem}（${item.message}）`).join('；')}`,
        }
      },
    }
  }

  private async previewSyncoj(profile: OjProfile, problems: readonly ProblemEntry[], plan: ContestEntry | undefined, contents: readonly string[]): Promise<Preview> {
    if (plan === undefined && problems.length > 1) throw usage('发布多道题到算衡时，请先存成比赛计划，再用 contest 指定')
    const { place } = this.request
    if (typeof place !== 'number') throw usage('发布到算衡时，place 要写场次的 id，可以用 places 列出')
    const accept = texts(this.request, 'accept') ?? []
    const unknown = accept.filter((entry) => entry !== 'overwrite' && entry !== 'running')
    if (unknown.length > 0) throw usage(`accept 只能包含 overwrite 与 running，不能写 ${unknown.join('、')}`)
    const action = { kind: 'syncoj-publish', profileId: profile.id, contestId: place, ...(plan === undefined ? { dir: problems[0]!.name } : { plan: plan.id }) } as const
    const { ok, message, command, preview } = await this.service.act(action)
    if (!ok || preview === undefined) return { shown: { connection: profile.id, place: { id: place, name: '' }, items: [], output: outputOf(command) }, bound: null, blocked: message, execute: async () => ({ ok: false }) }
    const { contest, inProgress, notes, reminders } = preview
    const items = preview.problems.map((entry, index) => ({
      problem: problems[index]?.name ?? entry.ident, change: entry.exists ? 'update' : 'create', pid: entry.ident, message: entry.title, changes: [], warnings: entry.warnings,
    }))
    const shownPlace = { id: contest.id, name: contest.name }
    const shown = { connection: profile.id, place: shownPlace, items, notes: [...notes, ...reminders] }
    return {
      shown, bound: [contents, contest.id, inProgress, items.map(({ problem, change, pid }) => [problem, change, pid])],
      needs: [...(items.some((item) => item.change === 'update') ? ['overwrite'] : []), ...(inProgress ? ['running'] : [])],
      execute: async () => {
        const job = await this.job(await this.service.act({ ...action, dryRun: false, overwrite: accept.includes('overwrite'), running: accept.includes('running') }))
        const done = job.status === 'ok'
        // 算衡一次全部写入或全部不写入。
        return { ok: done, message: job.message, connection: profile.id, place: shownPlace, items: items.map(({ problem, change, pid }) => ({ problem, change, status: done ? 'ok' : 'failed', pid, message: job.message })) }
      },
    }
  }

  createContest(): Promise<Result> {
    onlyFields(this.request, CONTEST_FIELDS)
    return this.confirmed(async () => {
      const id = text(this.request, 'contest')
      const { hours } = this.request
      if (typeof hours !== 'number') throw usage('缺少字段或类型错误：hours')
      const [start, rule] = [text(this.request, 'start'), text(this.request, 'rule') as ContestRule]
      const [pids, groups] = [texts(this.request, 'pids'), texts(this.request, 'groups')]
      const profile = await this.connect()
      const contest = this.findContest(await this.service.state(), id)
      const team = await this.team(profile)
      const action = {
        kind: 'contest-publish', id, profileId: profile.id, start, durationHours: hours, rule,
        ...(team === undefined ? {} : { team }), ...(pids === undefined ? {} : { pids }), ...(groups === undefined ? {} : { groups }),
      } as const
      const { ok, message, command, contestPlan } = await this.service.act(action)
      const where = { connection: profile.id, place: placeOf(team) }
      const shown = {
        ...where, contest: id, title: contest.title, start, hours, rule, groups: groups ?? [],
        problems: contestPlan?.problems ?? [], description: contestPlan?.description ?? '', output: outputOf(command),
      }
      return {
        shown, bound: [contest.title, contestPlan], ...(ok ? {} : { blocked: message }),
        execute: async () => {
          const job = await this.job(await this.service.act({ ...action, pids: contestPlan!.problems.map(({ pid }) => pid), dryRun: false }))
          return { ok: job.status === 'ok', message: job.message, ...where, contest: id, created: job.created ?? null, output: outputOf(job.command) }
        },
      }
    })
  }

  // ── 本地的读取与面板的动作 ────────────────────────────────────────────────
  // 回答的 result 与 preview 直接取自面板，结构可能随版本变化，不在承诺内。

  async checks(): Promise<Result> {
    onlyFields(this.request, ['dir'])
    return { result: { checks: await this.service.savedChecks(text(this.request, 'dir')) } }
  }

  async settings(): Promise<Result> {
    onlyFields(this.request, [])
    const { presets, retest, judging, machines, batchJobs, cores } = await this.service.state()
    return { result: { presets, retest, judging, machines, batchJobs, cores } }
  }

  async preset(): Promise<Result> {
    onlyFields(this.request, ['id'])
    const { topics: _, ...preset } = await this.service.preset(this.request.id === undefined ? undefined : text(this.request, 'id'))
    return { result: { preset } }
  }

  async git(): Promise<Result> {
    onlyFields(this.request, [])
    return { result: { git: await this.service.git() } }
  }

  async gitVersions(): Promise<Result> {
    onlyFields(this.request, ['dir'])
    return { result: { versions: await this.service.gitVersions(text(this.request, 'dir')) } }
  }

  async gitDiff(): Promise<Result> {
    onlyFields(this.request, ['dir', 'version'])
    return { result: { diff: await this.service.gitDiff(text(this.request, 'dir'), this.request.version === undefined ? undefined : text(this.request, 'version')) } }
  }

  async contestAnalysis(): Promise<Result> {
    onlyFields(this.request, ['id'])
    const contest = this.findContest(await this.service.state(), text(this.request, 'id'))
    return { result: { report: (await this.service.analysis(contest.id))?.last ?? null } }
  }

  async pick(): Promise<Result> {
    onlyFields(this.request, ['groups', 'repeat', 'save'])
    const title = this.request.save === undefined ? undefined : text(this.request, 'save')
    const { ok, message, picked = [] } = await this.service.act({ kind: 'contest-pick', groups: this.request.groups as never, repeat: flag(this.request, 'repeat') })
    const problems = picked.flatMap((group) => group.problems)
    const answer = { ok, message, problems, groups: picked }
    if (!ok || title === undefined) return answer
    const id = nextContestId((await this.service.state()).contests)
    const saved = await this.service.act({ kind: 'contest-save', contest: { id, title, problems } })
    return { ...answer, ok: saved.ok, message: `${message}\n${saved.message}（${id}）`, id }
  }

  async propose(): Promise<Result> {
    onlyFields(this.request, ['kind', 'items', 'note'])
    const { kind, items, note } = this.request
    try {
      const saved = await this.service.proposals.add({ kind, items, note, ...(this.token === undefined ? {} : { agent: this.token.name }) })
      return { message: proposalText(saved), ...saved }
    } catch (error) {
      throw error instanceof ProposalError ? usage(error.message) : error
    }
  }

  /** 执行面板的一个动作。 */
  async action(rule: OpenAction): Promise<Result> {
    const fields = rule.fields.split(' ').filter((field) => field !== '')
    const extra = [...(rule.connection === undefined ? [] : ['connection', 'login', ...(rule.connection === 'profileId' && this.operation !== 'contest-analyze' ? ['place'] : [])]), ...(needsConfirm(this.operation, this.request) ? ['confirm'] : [])]
    onlyFields(this.request, [...fields.map((field) => field.replace('?', '')), ...extra])
    const missing = fields.filter((field) => !field.endsWith('?') && this.request[field] === undefined)
    if (missing.length > 0) throw usage(`缺少字段：${missing.join('、')}`)
    const prepare = async (): Promise<WorkbenchAction> => {
      const { connection: _, login: __, place: ___, confirm: ____, ...given } = this.request
      if (this.operation === 'contest-save') return { kind: 'contest-save', contest: given } as never
      if (this.operation === 'import' && this.token !== undefined) await this.insideRoot(text(this.request, 'file'), '只能导入工作台根目录中的题目包')
      if ((this.operation === 'judge' || this.operation === 'stress') && this.request.source !== undefined && this.token !== undefined) {
        await this.insideRoot(resolve(this.service.rootDir, text(this.request, 'dir'), text(this.request, 'source')), '只能评测工作台根目录中的程序')
      }
      // 成绩表在本地时不需要连接；测试连接不需要登录。
      if (rule.connection === undefined || given.table !== undefined) return { ...given, kind: this.operation } as never
      const profile = await this.connect(this.operation === 'oj-test')
      const team = await this.team(profile)
      return { ...given, kind: this.operation, [rule.connection]: profile.id, ...(team === undefined ? {} : { team }) } as never
    }
    if (!needsConfirm(this.operation, this.request)) return this.perform(await prepare())
    return this.confirmed(async () => {
      const action = await prepare()
      const { preview, bound = preview, run = action, ...rest } = await this.look(action)
      return { shown: { preview }, bound, ...rest, execute: () => this.perform(run) }
    })
  }

  /** 令牌限定了工作台根目录，不能借导入读取别处的文件，也不能借评测运行别处的程序。 */
  private async insideRoot(file: string, what: string): Promise<void> {
    const [root, target] = await Promise.all([realpath(this.service.rootDir), realpath(resolve(this.service.rootDir, file)).catch(() => resolve(this.service.rootDir, file))])
    const inside = relative(root, target)
    if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw new ApiFailure('scope', `使用令牌时，${what}`)
  }

  /** 执行到结束。 */
  private async perform(action: WorkbenchAction): Promise<Result> {
    const outcome = await this.service.act(action)
    const { ok, message, command, state: _, batch, id, ...result } = outcome
    const common = { ok, message, output: outputOf(command), ...(id === undefined ? {} : { id }) }
    if (batch !== undefined) {
      const job = await this.finished()
      const failed = job.items.filter((item) => item.status === 'failed')
      return { ...common, ok: job.status === 'done' && failed.length === 0, message: job.message || (failed.length === 0 ? message : `${failed.length} 项没有通过：${failed.map((item) => item.name).join('、')}`), result: { batch: job } }
    }
    if (action.kind === 'verify') return { ...common, result: { report: this.service.verifyJobs[0]?.report ?? null } }
    if (action.kind === 'contest-analyze') return { ...common, result: { report: ok ? (await this.service.analysis(action.id))?.last ?? null : null } }
    return { ...common, result }
  }

  /** 预演一个本地的动作：会影响什么，以及确认时必须相同的部分。 */
  private async look(action: WorkbenchAction): Promise<Pick<Preview, 'blocked' | 'nothing'> & { readonly preview: JsonRecord; readonly bound?: unknown; readonly run?: WorkbenchAction }> {
    const asked = async (probe: WorkbenchAction): Promise<ActionOutcome & { readonly blocked?: string }> => {
      const outcome = await this.service.act(probe)
      return outcome.ok ? outcome : { ...outcome, blocked: outcome.message }
    }
    const stop = (blocked: string | undefined): { readonly blocked?: string } => (blocked === undefined ? {} : { blocked })
    switch (action.kind) {
      case 'problems-edit': {
        const { edits = [], blocked } = await asked({ ...action, dryRun: true })
        return { preview: { edits }, ...stop(blocked), nothing: edits.length === 0, run: { ...action, dryRun: false } }
      }
      case 'series-use': {
        const { seriesPlan } = await asked({ ...action, preview: true })
        return { preview: { seriesPlan } }
      }
      case 'generate': {
        const [problem] = this.find(await this.service.state(), [action.dir])
        const files = listNames(join(problem!.path, 'data'))
        return { preview: { dir: problem!.name, replaces: files.length }, bound: [await localDigest(problem!.path), files.length] }
      }
      case 'batch-check': {
        const problems = this.find(await this.service.state(), action.dirs)
        return {
          preview: { problems: problems.map(({ name, path }) => ({ dir: name, replaces: listNames(join(path, 'data')).length })) },
          bound: await Promise.all(problems.map(async ({ path }) => [await localDigest(path), listNames(join(path, 'data')).length])),
        }
      }
      case 'contest-delete': return { preview: { contest: planOf(this.findContest(await this.service.state(), action.id)) } }
      case 'tag-settle': {
        const problems = (await this.service.state()).problems.filter((problem) => problem.badges.tags.includes(action.tag))
        return { preview: { tag: action.tag, problems: problems.map((problem) => problem.name) }, bound: problems.map(({ name, badges }) => [name, badges.tags]) }
      }
      case 'preset-delete':
      case 'preset-save': {
        const { name, builtin, changed, rules, parts, cover, levels, texts } = await this.service.preset(action.id)
        const all: JsonRecord = { rules, parts, cover, levels, ...Object.fromEntries(Object.entries(texts).map(([kind, value]) => [kind, value.text])) }
        return action.kind === 'preset-delete' ? { preview: { name, builtin, changed }, bound: all } : { preview: { name, item: action.item, before: all[action.item] ?? null } }
      }
      case 'topic-save':
      case 'topic-merge':
      case 'topic-delete': {
        const { topics } = await this.service.preset(action.kind === 'topic-save' ? action.preset : undefined)
        const ids: readonly unknown[] = action.kind === 'topic-save' ? [action.topic] : action.kind === 'topic-delete' ? [action.topic] : [...(Array.isArray(action.from) ? action.from : []), action.into]
        const retag = 'retag' in action && action.retag !== undefined ? this.find(await this.service.state(), action.retag) : []
        return { preview: { before: topics.filter((topic) => ids.includes(topic.id)), retag: retag.map((problem) => problem.name) }, bound: [topics, retag.map(({ badges }) => badges.tags)] }
      }
      case 'topic-group-delete':
      case 'topic-group-reset': {
        const { groups, topics } = await this.service.preset()
        return { preview: { before: action.kind === 'topic-group-reset' ? groups : groups.filter((group) => group.id === action.group) }, bound: [groups, topics.map(({ id, group }) => [id, group])] }
      }
      case 'machine-remove': return { preview: { before: (await this.service.state()).machines.list.find((machine) => machine.id === action.id) ?? null } }
      case 'oj-languages-save': return { preview: { before: (await this.service.state()).oj.profiles.find((profile) => profile.id === action.id)?.languages ?? null } }
      case 'oj-levels-save': return { preview: { before: (await this.service.state()).oj.profiles.find((profile) => profile.id === action.id)?.levels ?? null } }
      case 'git-restore': {
        const [problem] = this.find(await this.service.state(), [action.dir])
        const version = (await this.service.gitVersions(action.dir)).find((entry) => entry.id === action.version || entry.short === action.version)
        if (version === undefined) throw usage(`没有这个版本：${String(action.version)}，可以用 git-versions 列出`)
        return { preview: { dir: problem!.name, version }, bound: [version.id, await localDigest(problem!.path)] }
      }
      case 'git-push': {
        const { push, blocked } = await asked({ kind: 'git-push' })
        if (push === undefined) return { preview: {}, blocked: blocked ?? '不能推送' }
        return { preview: { push }, nothing: push.versions === 0, run: { kind: 'git-push', accept: push.visibility, ignored: push.ignored } }
      }
      case 'git-remote': {
        const { remote: current = null } = await this.service.git()
        const { remote, blocked } = action.url === '' ? { remote: null, blocked: undefined } : await asked({ kind: 'git-remote', url: action.url })
        return { preview: { current, next: remote ?? null }, ...stop(blocked), run: { kind: 'git-remote', url: action.url, confirm: true } }
      }
      case 'git-move':
      case 'git-copy':
      case 'git-relocate': {
        const { status, reason, top, records, copy } = await this.service.git()
        return { preview: { top, records, copy, next: action.path }, ...stop(status === 'ready' ? undefined : reason ?? '还没有启用版本') }
      }
      default: throw new Error(`没有写怎样预演：${action.kind}`)
    }
  }

  /** 先预演；请求带有确认码，且与当时看到的相同时才执行。 */
  private async confirmed(prepare: () => Promise<Preview>): Promise<Result> {
    const code = this.request.confirm === undefined ? undefined : text(this.request, 'confirm')
    // 先作废再核对：之后无论成败，同一个码都不能再用，超时后重试不会重复创建。
    const approved = code === undefined ? undefined : this.confirmations.take(code)
    const { shown, bound, blocked, needs = [], nothing = false, execute } = await prepare()
    if (blocked !== undefined) return { ok: false, error: 'blocked', message: blocked, stage: 'preview', ...shown, needs, confirm: null }
    if (nothing) return { message: '已经一致，不需要执行', stage: 'preview', ...shown, needs, confirm: null }
    const { confirm: _, login: __, accept = [], ...request } = this.request
    const digest = createHash('sha256').update(canonical([this.service.rootDir, this.operation, this.token?.id ?? null, request, bound])).digest('hex')
    const preview = (): JsonRecord => ({ stage: 'preview', ...shown, needs, confirm: this.confirmations.issue(digest) })
    if (code === undefined) return { message: '预演通过，还没有改动任何内容。核对后带上 confirm 再次调用', ...preview() }
    if (approved !== digest) return { ok: false, error: 'changed', message: '确认码无效、已经用过或已过期，或者内容在预演之后有变化。没有执行，请核对新的预演', ...preview() }
    const missing = needs.filter((entry) => !(accept as readonly string[]).includes(entry))
    if (missing.length > 0) return { ok: false, error: 'needs-accept', message: `没有执行，请求的 accept 中还要写明：${missing.join('、')}`, ...preview() }
    const { ok = true, ...result } = await execute()
    return { ok, ...(ok ? {} : { error: 'failed' as const }), stage: 'done', ...result }
  }

  /**
   * 请求中的连接；请求带有登录信息时先登录，只在本次调用中有效。
   * @param optional - 没有登录时也可以继续。
   */
  private async connect(optional = false): Promise<OjProfile> {
    const id = text(this.request, 'connection')
    const { oj, credentials } = await this.service.state()
    const profile = oj.profiles.find((entry) => entry.id === id)
    if (profile === undefined) throw usage(`没有这个连接：${id}，可以用 connections 列出，在面板的「OJ」页添加`)
    const { login } = this.request
    if (login === undefined) {
      if (!optional && credentials[id]?.configured !== true) throw new ApiFailure('login', `${profile.name || id} 还没有登录。请在请求中写 login${profile.credentialEnv === '' ? '，或在面板登录时勾选「记住密码」' : `，在面板登录时勾选「记住密码」，或设置环境变量 ${profile.credentialEnv}`}`)
      return profile
    }
    if (!isRecord(login)) throw usage('login 应为 {"password": "…"} 或 {"token": "…"}')
    onlyFields(login, ['password', 'token'])
    if ((login.password === undefined) === (login.token === undefined)) throw usage('login 要写 password 或 token 中的一个')
    if (login.password !== undefined && profile.kind === 'syncoj') throw usage(`${OJ_LABELS.syncoj} 请用访问令牌登录，写成 {"token": "…"}`)
    const { ok, message } = await this.service.signInOnce(id, login.password === undefined ? { token: text(login, 'token') } : { password: text(login, 'password') })
    if (!ok) throw new ApiFailure('login', message)
    return profile
  }

  /** 位置的名称会记在题目的发布记录里，所以读一次列表，同时确认账号能用它。 */
  private async team(profile: OjProfile): Promise<TeamRef | undefined> {
    const { place } = this.request
    if (place === undefined || place === null) return undefined
    if (!hasTeams(profile.kind)) throw usage(`${OJ_LABELS[profile.kind]} 没有可以选择的位置，不要写 place`)
    if (typeof place !== 'number' && typeof place !== 'string') throw usage('place 应为 places 列出的 id')
    const { ok, message, teams = [] } = await this.service.act({ kind: 'oj-teams', id: profile.id })
    if (!ok) throw new ApiFailure('failed', message)
    const team = teams.find((entry) => entry.id === place)
    if (team === undefined) throw usage(`没有这个位置，或账号没有权限：${place}，可以用 places 列出`)
    return { id: team.id, name: team.name }
  }

  /** 动作的字段直接来自请求，类型可能不对。 */
  private find(state: WorkbenchState, given: unknown): ProblemEntry[] {
    if (!Array.isArray(given) || !given.every((entry): entry is string => typeof entry === 'string')) throw usage('题目应为相对工作台根目录的路径，多道题写成字符串数组')
    const found = given.map((entry) => {
      const name = isAbsolute(entry) ? relative(this.service.rootDir, resolve(entry)).split(sep).join('/') : posix.normalize(entry.replace(/\\/g, '/')).replace(/\/$/, '')
      const problem = state.problems.find((candidate) => candidate.name === name)
      if (problem === undefined) throw usage(`没有这道题：${entry}，请写相对工作台根目录的路径`)
      return problem
    })
    const repeated = found.find((problem, index) => found.indexOf(problem) !== index)
    if (repeated !== undefined) throw usage(`题目重复：${repeated.name}`)
    return found
  }

  private findContest(state: WorkbenchState, id: string): ContestEntry {
    const contest = state.contests.find((entry) => entry.id === id)
    if (contest === undefined) throw usage(`没有这个比赛计划：${id}，可以用 contests 列出`)
    return contest
  }

  private async batch(action: Parameters<WorkbenchService['act']>[0]) {
    await this.service.act(action)
    const job = await this.finished()
    if (job.status === 'failed') throw new ApiFailure('failed', job.message)
    return job.items
  }

  /** 等当前的批量操作结束。 */
  private async finished() {
    while (this.service.batch.running) await new Promise((done) => setTimeout(done, POLL_MS))
    return this.service.batch.job!
  }

  private async job({ job }: Awaited<ReturnType<WorkbenchService['act']>>): Promise<PublishJob> {
    if (job === undefined) throw new ApiFailure('failed', '没有开始发布')
    while (this.service.publishJob?.status === 'running') await new Promise((done) => setTimeout(done, POLL_MS))
    return this.service.publishJob!
  }
}

/** 题目目录中各文件的大小与修改时间，用来发现预演之后的改动。 */
async function localDigest(dir: string): Promise<string> {
  const { files } = await listProblemFiles(dir, undefined, Infinity)
  const facts = files.map(({ path }) => {
    const info = statSync(join(dir, path), { throwIfNoEntry: false })
    return [path, info?.size, info?.mtimeMs]
  })
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex')
}

/** 键按名称排序的 JSON，使字段的先后不影响确认码。 */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, entry: unknown) => (isRecord(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry))
}

interface Operation {
  /** 这次请求要的权限；空请求得到最低的要求。 */
  readonly scopes: (request: JsonRecord) => readonly Scope[]
  readonly run: (api: ExternalApi) => Promise<Result>
}

const needs = (...scopes: Scope[]) => (): readonly Scope[] => scopes

const OPERATIONS: Readonly<Record<string, Operation>> = {
  info: { scopes: needs(), run: (api) => api.info() },
  topics: { scopes: needs('read_problems'), run: (api) => api.topics() },
  problems: { scopes: ({ content }) => (content === undefined || content === false ? ['read_problems'] : ['read_problems', 'read_content']), run: (api) => api.problems() },
  contests: { scopes: needs('read_problems'), run: (api) => api.contests() },
  connections: { scopes: needs('read_problems'), run: (api) => api.connections() },
  places: { scopes: needs('read_problems'), run: (api) => api.places() },
  publish: { scopes: needs('publish'), run: (api) => api.publish() },
  'create-contest': { scopes: needs('create_contest'), run: (api) => api.createContest() },
  pick: { scopes: ({ save }) => (save === undefined ? ['read_problems'] : ['read_problems', 'manage_contests']), run: (api) => api.pick() },
  propose: { scopes: needs('propose'), run: (api) => api.propose() },
  checks: { scopes: needs('read_problems'), run: (api) => api.checks() },
  settings: { scopes: needs('read_problems'), run: (api) => api.settings() },
  // 含模板的全文，但不含题目。
  preset: { scopes: needs('read_problems'), run: (api) => api.preset() },
  git: { scopes: needs('read_problems'), run: (api) => api.git() },
  'git-versions': { scopes: needs('read_problems'), run: (api) => api.gitVersions() },
  'git-diff': { scopes: needs('read_content'), run: (api) => api.gitDiff() },
  'contest-analysis': { scopes: needs('read_scores'), run: (api) => api.contestAnalysis() },
  ...Object.fromEntries(Object.keys(ACTIONS).flatMap((kind) => {
    const rule = openAction(kind)
    return rule === undefined ? [] : [[kind, { scopes: (request: JsonRecord) => scopesOf(kind, request), run: (api: ExternalApi) => api.action(rule) }]]
  })),
}

/** 核对令牌能不能发出这个请求。 */
function requireAllowed(token: ApiToken, root: string, operation: Operation, request: JsonRecord): void {
  if (isExpired(token)) throw new ApiFailure('token-expired', `令牌「${token.name}」已过期，请重新签发`)
  if (!isForRoot(token, root)) throw new ApiFailure('scope', `令牌「${token.name}」只能用于 ${token.root}，不能用于 ${root}`)
  const missing = operation.scopes(request).filter((scope) => !token.scopes.includes(scope))
  if (missing.length > 0) throw new ApiFailure('forbidden', `令牌「${token.name}」没有这项权限：${missing.map((scope) => `${scope}（${SCOPES[scope]}）`).join('；')}`)
}

/** 写进调用记录的对象：只取名称，不记登录信息、全文与输出。 */
function targetOf(request: JsonRecord): string {
  const parts = ['dir', 'dirs', 'problems', 'contest', 'id', 'ids', 'connection', 'place', 'topic', 'tag', 'group'].flatMap((field) => {
    const values = [request[field]].flat().filter((value) => typeof value === 'string' || typeof value === 'number')
    return values.length === 0 ? [] : [`${field}=${values.slice(0, 20).join(',')}${values.length > 20 ? `…共 ${values.length} 个` : ''}`]
  })
  return parts.join(' ').slice(0, 500)
}

/**
 * 执行一次对外接口的调用。任何失败都写在回答里，不抛出异常。
 * @param secret - 访问令牌；没有时不限制，也不记录。空字符串算作无效的令牌，不能当作没有。
 */
export async function callExternalApi(service: WorkbenchService, name: string | undefined, input: string, secret?: string): Promise<ApiAnswer> {
  const answer = ({ ok = true, error, message = '', ...rest }: Result): ApiAnswer => ({ api: API_VERSION, ok, ...(ok ? {} : { error: error ?? 'failed' }), message, ...rest })
  const tokens = secret === undefined ? undefined : new ApiTokens(service.homeDir)
  let token: ApiToken | undefined
  let target = ''
  const call = async (): Promise<ApiAnswer> => {
    if (tokens !== undefined) {
      token = tokens.find(secret!)
      if (token === undefined) throw new ApiFailure('token', '访问令牌不正确或已撤销。请重新签发，或去掉环境变量 AHO_API_TOKEN')
    }
    const operation = name !== undefined && Object.hasOwn(OPERATIONS, name) ? OPERATIONS[name]! : undefined
    if (operation === undefined) {
      const reason = name !== undefined && Object.hasOwn(ACTIONS, name) ? ACTIONS[name as keyof typeof ACTIONS] : undefined
      throw usage(typeof reason === 'string' ? `${name} 不对外开放：${reason}` : `${name === undefined ? '缺少接口名称' : `没有这个接口：${name}`}，可选 ${Object.keys(OPERATIONS).join('、')}`)
    }
    let request: unknown
    try {
      request = input.trim() === '' ? {} : JSON.parse(input.replace(/^\uFEFF/, ''))
    } catch {
      throw usage('标准输入不是有效的 JSON')
    }
    if (!isRecord(request)) throw usage('请求应为 JSON 对象')
    target = targetOf(request)
    if (token !== undefined) requireAllowed(token, service.rootDir, operation, request)
    return answer(await operation.run(new ExternalApi(service, name!, request, token)))
  }
  const result = await call().catch((error: unknown) => {
    const code = error instanceof ApiFailure ? error.code : error instanceof BadRequestError ? 'usage' : 'failed'
    return answer({ ok: false, error: code, message: error instanceof Error ? error.message : String(error) })
  })
  try {
    tokens?.record({ token: token?.id ?? null, name: token?.name ?? null, operation: (name ?? '').slice(0, 80), target, result: result.ok ? (result.stage === 'preview' ? 'preview' : 'ok') : result.error! })
  } catch (error) {
    // 操作已经执行，不能因为记录失败而报告失败，否则调用方会重试。
    console.error(`[WARN] 没有写入调用记录：${error instanceof Error ? error.message : String(error)}`)
  }
  return result
}
