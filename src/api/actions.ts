/**
 * 面板的每个动作怎样对外开放：要什么权限、可以写哪些字段、是否先预演再确认，或者为什么不开放。
 *
 * 类型要求每个动作都写在这里，所以新增动作时必须先决定是否开放。开放的动作在 `algohone api` 中与动作同名，
 * 名称与字段属于对外接口，承诺见 `docs/api.md`：可以增加，不能改名、删除或改变含义。
 *
 * @module @muyangplus/algohone/api/actions
 */
import type { Scope } from './access.js'
import type { WorkbenchAction } from './contract.js'

export type ActionKind = WorkbenchAction['kind']

export interface OpenAction {
  readonly scopes: readonly Scope[]
  /** 可以写的字段，以空格分隔；以 `?` 结尾的可以省略。 */
  readonly fields: string
  /** 先预演，带上确认码再执行。 */
  readonly confirm?: true
  /** 要用到 OJ 连接：请求写 `connection`，可以写 `login`，值交给动作的这个字段。 */
  readonly connection?: 'id' | 'profileId'
}

/** 不开放的原因。 */
type Closed = string

const CONNECTION = '会改动连接。改了地址，记住的密码就可能发到别处'
const LOGIN = '涉及保存的登录信息。只用一次的登录写在请求的 login 中'
const SECRETS = '涉及保存的密码与密钥，要由使用者在面板中操作'
const AGENT = '会改动 agent 的配置'
const UPDATE = '更新程序本身，请用面板或 algohone update'
const DECIDE = '要由使用者在面板中决定'
const MODEL = '涉及 API 密钥，并会产生费用'
const INSTRUCT = '相当于让 agent 执行任意指令'
const VIEW = '只影响面板的显示'
const PUBLISH = '由 publish 提供'

export const ACTIONS: Readonly<Record<ActionKind, OpenAction | Closed>> = {
  'problem-create': { scopes: ['edit_problems'], fields: 'dir title type difficulty? tags timeMs memoryMb' },
  import: { scopes: ['edit_problems'], fields: 'file' },
  'problems-edit': { scopes: ['edit_problems'], fields: 'dirs difficulty? add? remove?', confirm: true },
  'statement-save': { scopes: ['edit_problems'], fields: 'dir hide misleading' },
  'tag-settle': { scopes: ['edit_problems', 'manage_settings'], fields: 'tag change', confirm: true },
  generate: { scopes: ['edit_problems', 'run_checks'], fields: 'dir answersOnly?', confirm: true },

  check: { scopes: ['run_checks'], fields: 'dir' },
  judge: { scopes: ['run_checks'], fields: 'dir source? timeLimitMs?' },
  verify: { scopes: ['run_checks'], fields: 'dir' },
  validate: { scopes: ['run_checks'], fields: 'dir' },
  stress: { scopes: ['run_checks'], fields: 'dir source? rounds?' },
  'batch-check': { scopes: ['run_checks'], fields: 'dirs steps rerun?' },
  'speed-check': { scopes: ['run_checks'], fields: '' },

  doctor: { scopes: ['read_problems'], fields: '' },
  similar: { scopes: ['read_content'], fields: 'dir' },
  // 带 report 时另外要求 edit_problems，见 scopesOf。
  review: { scopes: ['read_content'], fields: 'dir items? report?' },

  build: { scopes: ['build'], fields: 'dir target' },
  'batch-build': { scopes: ['build'], fields: 'dirs target' },
  'contest-build': { scopes: ['build'], fields: 'id' },
  'batch-contest-build': { scopes: ['build'], fields: 'ids' },
  'contest-solutions': { scopes: ['build'], fields: 'id' },
  'blind-export': { scopes: ['build'], fields: 'dirs' },

  'contest-save': { scopes: ['manage_contests'], fields: 'id title problems preset? subtitle? level? time?' },
  'contest-delete': { scopes: ['manage_contests'], fields: 'id', confirm: true },
  'contest-pick': '由 pick 提供',

  'oj-test': { scopes: ['read_problems'], fields: '', connection: 'id' },
  'oj-compare': { scopes: ['publish'], fields: 'dir pid?', connection: 'profileId' },
  'oj-next-ids': { scopes: ['publish'], fields: 'dirs', connection: 'profileId' },
  'oj-teams': '由 places 提供',
  'syncoj-contests': '由 places 提供',
  publish: PUBLISH,
  'oj-update': PUBLISH,
  'batch-publish-plan': PUBLISH,
  'batch-publish': PUBLISH,
  'syncoj-publish': PUBLISH,
  'contest-publish': '由 create-contest 提供',
  'contest-analyze': { scopes: ['read_scores'], fields: 'id table? contest?', connection: 'profileId' },

  'preset-use': { scopes: ['manage_settings'], fields: 'id' },
  'preset-copy': { scopes: ['manage_settings'], fields: 'id name' },
  'preset-rename': { scopes: ['manage_settings'], fields: 'id name' },
  'preset-delete': { scopes: ['manage_settings'], fields: 'id', confirm: true },
  'preset-save': { scopes: ['manage_settings'], fields: 'id item value', confirm: true },
  // 带 retag 时会改题目，另外要求 edit_problems，见 scopesOf。
  'topic-save': { scopes: ['manage_settings'], fields: 'preset topic? name aliases difficulty included? group? retag?', confirm: true },
  'topic-merge': { scopes: ['manage_settings'], fields: 'from into retag?', confirm: true },
  'topics-include': { scopes: ['manage_settings'], fields: 'preset topics included' },
  'topic-delete': { scopes: ['manage_settings'], fields: 'topic', confirm: true },
  'topic-group-save': { scopes: ['manage_settings'], fields: 'group? name color' },
  'topic-group-delete': { scopes: ['manage_settings'], fields: 'group', confirm: true },
  'topic-group-reset': { scopes: ['manage_settings'], fields: '', confirm: true },
  'series-use': { scopes: ['manage_settings'], fields: 'series', confirm: true },
  'retest-save': { scopes: ['manage_settings'], fields: 'settings' },
  'judging-save': { scopes: ['manage_settings'], fields: 'settings' },
  'machine-use': { scopes: ['manage_settings'], fields: 'id' },
  'machine-add': { scopes: ['manage_settings'], fields: 'name result' },
  'machine-remove': { scopes: ['manage_settings'], fields: 'id', confirm: true },
  // 会把读到的语言写进连接，所以不算只读。
  'oj-languages': { scopes: ['manage_settings'], fields: '', connection: 'id' },
  'oj-languages-save': { scopes: ['manage_settings'], fields: 'choice', confirm: true, connection: 'id' },
  'oj-levels-save': { scopes: ['manage_settings'], fields: 'levels', confirm: true, connection: 'id' },

  'git-init': { scopes: ['manage_git'], fields: '' },
  'git-save': { scopes: ['manage_git'], fields: 'dir? dirs? message? data? ignored?' },
  'git-restore': { scopes: ['manage_git'], fields: 'dir version', confirm: true },
  'git-push': { scopes: ['manage_git'], fields: '', confirm: true },
  'git-remote': { scopes: ['manage_git'], fields: 'url', confirm: true },
  'git-move': { scopes: ['manage_git'], fields: 'path', confirm: true },
  'git-copy': { scopes: ['manage_git'], fields: 'path', confirm: true },
  'git-relocate': { scopes: ['manage_git'], fields: 'path', confirm: true },

  'oj-save': CONNECTION,
  'oj-delete': CONNECTION,
  'oj-set-active': CONNECTION,
  'oj-login': LOGIN,
  'oj-sign-in': LOGIN,
  'oj-credential-set': LOGIN,
  'oj-credential-clear': LOGIN,
  'oj-exposed-clear': LOGIN,
  'secrets-unlock': SECRETS,
  'secrets-protect': SECRETS,
  'secrets-unprotect': SECRETS,
  'secrets-move': SECRETS,
  'secrets-reset': SECRETS,
  'env-install': AGENT,
  'env-uninstall': AGENT,
  'update-check': UPDATE,
  'update-install': UPDATE,
  'update-restart': UPDATE,
  'update-later': UPDATE,
  'update-settings': UPDATE,
  'proposal-apply': DECIDE,
  'proposal-edit': DECIDE,
  'proposal-dismiss': DECIDE,
  'model-save': MODEL,
  'model-delete': MODEL,
  'model-test': MODEL,
  'model-list': MODEL,
  'model-stop': '只能停止同一个进程中的模型，而每次调用都是新的进程',
  'draft-apply': DECIDE,
  'draft-dismiss': DECIDE,
  'inbox-send': INSTRUCT,
  'inbox-remove': INSTRUCT,
  'inbox-confirm': INSTRUCT,
  'batch-stop': '只能停止同一个进程中的批量操作，而每次调用都是新的进程',
  'batch-jobs': '请用 algohone config batch-jobs',
  'batch-view': VIEW,
  'knowledge-view': VIEW,
  'sidebar-view': VIEW,
  'code-theme': VIEW,
  'guide-done': VIEW,
  open: '在使用者的桌面上打开目录，对调用方没有用',
}

/** 开放的动作。 */
export function openAction(kind: string): OpenAction | undefined {
  const rule = Object.hasOwn(ACTIONS, kind) ? ACTIONS[kind as ActionKind] : undefined
  return typeof rule === 'object' ? rule : undefined
}

/** 批量检查选了「数据」时会重造数据。 */
function remakesData(kind: string, request: Readonly<Record<string, unknown>>): boolean {
  return kind === 'batch-check' && Array.isArray(request.steps) && request.steps.includes('data')
}

/** 这个请求是否先预演再确认。批量检查只在重造数据时会覆盖内容。 */
export function needsConfirm(kind: string, request: Readonly<Record<string, unknown>>): boolean {
  return openAction(kind)?.confirm === true || remakesData(kind, request)
}

/** 这次请求要的全部权限，有些字段另外要求权限。 */
export function scopesOf(kind: string, request: Readonly<Record<string, unknown>>): readonly Scope[] {
  const own = openAction(kind)?.scopes ?? []
  if (kind === 'review' && request.report !== undefined) return [...own, 'edit_problems']
  if ((kind === 'topic-save' || kind === 'topic-merge') && request.retag !== undefined) return [...own, 'edit_problems']
  if (remakesData(kind, request)) return [...own, 'edit_problems']
  return own
}
