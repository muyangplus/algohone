/**
 * 对外接口的访问令牌：签发、核对、撤销与调用记录。
 *
 * 令牌限制的是拿着它调用 `algohone api` 的程序，用来防止误操作并留下记录。它防不住这台电脑上的恶意程序：
 * 能用同一账号运行程序的，本来就能直接读写这些文件。
 *
 * @module @muyangplus/algohone/api/access
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** 权限的名称与说明。已有的名称不能改，新的权限不会自动加给旧令牌。 */
export const SCOPES = {
  read_problems: '读取题目列表、检查结果、知识点、比赛计划、连接、设置与版本记录，不含题面与代码全文',
  read_content: '读取题面、题解、代码与改动的全文',
  edit_problems: '新建、导入题目，修改难度、标签与题面设置，保存审查结果；与 run_checks 一起可以重造数据',
  run_checks: '检查、评测、验题、对拍与测速，会运行题目中的程序',
  build: '生成题目包、比赛材料与盲审题面',
  manage_contests: '新建、修改与删除比赛计划',
  publish: '核对、发布与更新 OJ 上的题目',
  create_contest: '在 OJ 上创建比赛',
  read_scores: '取得比赛成绩并分析',
  manage_settings: '修改模板预设、知识点、赛事系列与评测设置',
  manage_git: '保存、恢复与推送题目版本，更换保存位置',
  propose: '提交修改建议，由使用者在面板中决定是否采用',
} as const
export type Scope = keyof typeof SCOPES
/** 只读的权限；签发时含其他权限的，默认有效期较短。 */
export const isReadScope = (scope: Scope): boolean => scope.startsWith('read_')

export interface ApiToken {
  readonly id: string
  readonly name: string
  readonly scopes: readonly Scope[]
  /** 只能用于这个工作台根目录。 */
  readonly root: string
  readonly createdAt: string
  /** 没有时不过期。 */
  readonly expiresAt?: string
  readonly revokedAt?: string
}

interface StoredToken extends ApiToken {
  /** 令牌的 SHA-256。令牌是随机生成的 32 字节，不需要加盐或放慢计算。 */
  readonly hash: string
}

export interface CallRecord {
  readonly at: string
  /** 令牌无效时为 null。 */
  readonly token: string | null
  readonly name: string | null
  readonly operation: string
  readonly target: string
  /** `ok`、`preview` 或错误代码。 */
  readonly result: string
}

/** 记录超过这个大小时换一个文件，只保留上一个。 */
const LOG_BYTES = 2 * 1024 * 1024
export const DAY_MS = 24 * 60 * 60_000

const hashOf = (secret: string): string => createHash('sha256').update(secret).digest('hex')

/** 同一个目录的不同写法得到相同的结果。 */
function canonicalRoot(root: string): string {
  let path = resolve(root)
  try {
    path = realpathSync.native(path)
  } catch {
    // 目录已经不存在，按原样比较。
  }
  return process.platform === 'win32' ? path.toLowerCase() : path
}

export const isForRoot = (token: ApiToken, root: string): boolean => canonicalRoot(token.root) === canonicalRoot(root)
export const isExpired = ({ expiresAt }: ApiToken): boolean => expiresAt !== undefined && !(Date.parse(expiresAt) > Date.now())

export class ApiTokens {
  private readonly file: string
  private readonly log: string

  constructor(private readonly homeDir: string) {
    this.file = join(homeDir, 'api-tokens.json')
    this.log = join(homeDir, 'api-calls.jsonl')
  }

  private read(): StoredToken[] {
    let text: string
    try {
      text = readFileSync(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    try {
      const { tokens } = JSON.parse(text) as { tokens?: unknown }
      if (Array.isArray(tokens)) return tokens as StoredToken[]
    } catch {
      // 在下面统一报告。
    }
    // 不能当作没有令牌：再签发一枚会覆盖文件，丢掉撤销的记录。
    throw new Error(`令牌文件已损坏：${this.file}`)
  }

  private write(tokens: readonly StoredToken[]): void {
    mkdirSync(this.homeDir, { recursive: true })
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      writeFileSync(temporary, `${JSON.stringify({ format: 1, tokens }, null, 2)}\n`, { mode: 0o600 })
      renameSync(temporary, this.file)
    } finally {
      rmSync(temporary, { force: true })
    }
  }

  list(): ApiToken[] {
    return this.read().map(({ hash: _, ...token }) => token)
  }

  /** 签发一枚令牌；明文只在这里返回一次。 */
  issue({ name, scopes, root, days }: { readonly name: string; readonly scopes: readonly Scope[]; readonly root: string; /** 没有时不过期。 */ readonly days?: number | undefined }): { readonly secret: string; readonly token: ApiToken } {
    const tokens = this.read()
    const secret = `aho_${randomBytes(32).toString('base64url')}`
    const token: ApiToken = {
      id: randomBytes(4).toString('hex'), name, scopes, root: resolve(root), createdAt: new Date().toISOString(),
      ...(days === undefined ? {} : { expiresAt: new Date(Date.now() + days * DAY_MS).toISOString() }),
    }
    this.write([...tokens, { ...token, hash: hashOf(secret) }])
    return { secret, token }
  }

  /** 立即作废，保留记录。@returns 没有这枚令牌时为 undefined。 */
  revoke(id: string): ApiToken | undefined {
    const tokens = this.read()
    const found = tokens.find((token) => token.id === id)
    if (found === undefined) return undefined
    const { hash, ...token } = { ...found, revokedAt: found.revokedAt ?? new Date().toISOString() }
    this.write(tokens.map((entry) => (entry.id === id ? { ...token, hash } : entry)))
    return token
  }

  /** 明文对应的令牌，包括已过期的；没有或已撤销时为 undefined。 */
  find(secret: string): ApiToken | undefined {
    const hash = hashOf(secret)
    const found = this.read().find((token) => token.hash === hash && token.revokedAt === undefined)
    if (found === undefined) return undefined
    const { hash: _, ...token } = found
    return token
  }

  record(call: Omit<CallRecord, 'at'>): void {
    mkdirSync(this.homeDir, { recursive: true })
    if ((statSync(this.log, { throwIfNoEntry: false })?.size ?? 0) > LOG_BYTES) renameSync(this.log, `${this.log}.1`)
    appendFileSync(this.log, `${JSON.stringify({ at: new Date().toISOString(), ...call })}\n`, { mode: 0o600 })
  }

  /** 最近的调用，新的在后。 */
  calls(limit: number): CallRecord[] {
    const lines = [`${this.log}.1`, this.log].flatMap((file) => {
      try {
        return readFileSync(file, 'utf8').split('\n')
      } catch {
        return []
      }
    })
    return lines.filter((line) => line !== '').slice(-limit).flatMap((line) => {
      try {
        return [JSON.parse(line) as CallRecord]
      } catch {
        return []
      }
    })
  }
}
