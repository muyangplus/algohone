/**
 * OpenAI 兼容接口的客户端：对话、工具调用与模型列表。
 *
 * 各家在消息里附带自己的字段，例如思考内容与签名，下一次请求要原样送回，所以这里保留所有不认识的字段。
 *
 * @module @muyangplus/algohone/api/model-client
 */
import type { IncomingMessage } from 'node:http'
import { isIP } from 'node:net'
import type { ModelUsage } from './contract.js'
import { openRequest } from './lines.js'

/** 这么久没有收到任何内容就放弃。本机的大模型可能要几分钟才开始回答。 */
const IDLE_MS = 10 * 60_000
/** 一次回答最多接收这么多字节。 */
const ANSWER_LIMIT = 64 * 1024 * 1024
/** 限流、服务出错与断线时的重试次数，以及第一次重试前等多久。 */
const RETRIES = 4
const RETRY_MS = 2_000
const RETRY_MAX_MS = 60_000

/** 服务拒绝了请求，或者连不上。说明里不含密钥。 */
export class ModelError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message)
  }
}

export interface ToolCall {
  readonly id: string
  readonly type: 'function'
  readonly function: { readonly name: string; readonly arguments: string }
}

export interface Message {
  readonly role: 'system' | 'user' | 'assistant' | 'tool'
  readonly content: string | null
  readonly tool_calls?: readonly ToolCall[]
  readonly tool_call_id?: string
}

/** 提供给模型的一个工具；`parameters` 是 JSON Schema。 */
export interface ToolSpec {
  readonly name: string
  readonly description: string
  readonly parameters: object
}

export interface Endpoint {
  readonly base: string
  readonly model: string
  readonly key: string | undefined
  readonly proxyFor: (url: URL) => string | undefined
}

export interface Answer {
  readonly message: Message
  readonly usage: ModelUsage
  /** 到达输出上限，回答不完整。 */
  readonly cut: boolean
}

type Fields = Record<string, unknown>

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 本机与内网的地址。 */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) === 4) return /^(?:127|10)\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\.|^169\.254\./.test(host)
  if (isIP(host) === 6) return host === '::1' || /^f[cde]/i.test(host)
  return host === 'localhost' || /\.(?:localhost|local|lan|internal)$/.test(host) || !host.includes('.')
}

/** 整理接口地址。整个对话地址粘贴进来时去掉末尾；经过公网时只接受 https，否则密钥会明文传输。 */
export function normalizeBase(input: string): string {
  const text = input.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/+$/, '')
  if (!URL.canParse(text)) throw new ModelError('接口地址应当是完整的网址，例如 https://api.deepseek.com')
  const url = new URL(text)
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') throw new ModelError('接口地址中不能有账号、密码、问号和井号，密钥请填在「API 密钥」中')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isPrivateHost(url.hostname))) throw new ModelError('接口地址应当以 https:// 开头；只有本机与内网的地址可以用 http://')
  return text
}

/** 收到的报错里的说明。有的服务会带上密钥的一部分，所以把密钥盖住。 */
function reasonOf(text: string, key: string | undefined): string {
  let reason = text
  try {
    const parsed: unknown = JSON.parse(text)
    const body: unknown = Array.isArray(parsed) ? parsed[0] : parsed
    const error = isFields(body) ? body.error ?? body : body
    if (isFields(error) && typeof error.message === 'string') reason = error.message
    else if (typeof error === 'string') reason = error
  } catch {
    // 不是 JSON，例如代理返回的网页。
    reason = text.replace(/<[^>]*>/g, ' ')
  }
  const hidden = key === undefined || key === '' ? reason : reason.replaceAll(key, '…')
  return hidden.replace(/\s+/g, ' ').trim().slice(0, 500)
}

const STATUS_TEXT: Readonly<Record<number, string>> = {
  401: '密钥无效', 402: '余额不足', 403: '没有权限', 404: '地址或模型名不正确', 413: '内容过长', 429: '请求过于频繁，或额度已用完',
}

const NETWORK_TEXT: Readonly<Record<string, string>> = {
  ECONNREFUSED: '对方没有在运行', ENOTFOUND: '找不到这个地址', EAI_AGAIN: '找不到这个地址', ETIMEDOUT: '很久没有回应', ECONNRESET: '连接中断',
}

async function readAll(response: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response) {
    chunks.push(chunk as Buffer)
    size += (chunk as Buffer).length
    if (size > limit) break
  }
  return Buffer.concat(chunks).subarray(0, limit).toString('utf8')
}

/** 把流式回答的一段并入已经收到的部分：文字相接，按 `index` 合并工具调用，其余字段取后到的。 */
function merge(into: Fields, delta: Fields): void {
  for (const [name, value] of Object.entries(delta)) {
    if (value === null || value === undefined) continue
    const before = into[name]
    if (name === 'tool_calls' && Array.isArray(value)) {
      const calls = (Array.isArray(before) ? before : into[name] = []) as Fields[]
      for (const part of value) {
        if (!isFields(part)) continue
        const { index, ...rest } = part
        // 个别服务不写 index：带有编号的是新的调用，否则接着上一个。
        const at = typeof index === 'number' ? index : typeof rest.id === 'string' && rest.id !== '' ? calls.length : Math.max(0, calls.length - 1)
        merge(calls[at] ??= {}, rest)
      }
    } else if (isFields(value)) merge((isFields(before) ? before : into[name] = {}) as Fields, value)
    // 这些字段每一段都可能重复出现，不能相接。
    else if (typeof value === 'string' && typeof before === 'string' && !['role', 'id', 'type', 'name'].includes(name)) into[name] = before + value
    else if (Array.isArray(value) && Array.isArray(before)) before.push(...(value as unknown[]))
    else if (!(value === '' && typeof before === 'string')) into[name] = value
  }
}

function usageOf(value: unknown): ModelUsage | undefined {
  if (!isFields(value)) return undefined
  const count = (name: string): number => (typeof value[name] === 'number' ? value[name] : 0)
  return { input: count('prompt_tokens'), output: count('completion_tokens') }
}

/** 读取一次回答，流式与整段返回的都可以。 */
async function readAnswer(response: IncomingMessage, key: string | undefined): Promise<Answer> {
  const message: Fields = {}
  let usage: ModelUsage = { input: 0, output: 0 }
  let finish: unknown
  let ended = false
  const accept = (body: unknown): void => {
    if (!isFields(body)) return
    if (body.error !== undefined && body.error !== null) throw new ModelError(`服务返回错误：${reasonOf(JSON.stringify(body), key)}`, 500)
    usage = usageOf(body.usage) ?? usage
    const choice: unknown = Array.isArray(body.choices) ? body.choices[0] : undefined
    if (!isFields(choice)) return
    const part = choice.delta ?? choice.message
    if (isFields(part)) merge(message, part)
    finish = choice.finish_reason ?? finish
  }
  if (/^application\/json/i.test(response.headers['content-type'] ?? '')) {
    const text = await readAll(response, ANSWER_LIMIT)
    try {
      accept(JSON.parse(text))
    } catch (error) {
      throw error instanceof ModelError ? error : new ModelError('服务返回的内容不是 JSON，请核对接口地址')
    }
    ended = true
  } else {
    let size = 0
    let rest = ''
    const decoder = new TextDecoder()
    const line = (text: string): void => {
      if (!text.startsWith('data:')) return
      const data = text.slice(5).trim()
      if (data === '[DONE]') ended = true
      else if (data !== '') {
        let body: unknown
        try {
          body = JSON.parse(data)
        } catch {
          throw new ModelError('服务返回的内容无法解析')
        }
        accept(body)
      }
    }
    for await (const chunk of response) {
      size += (chunk as Buffer).length
      if (size > ANSWER_LIMIT) throw new ModelError('回答过长')
      rest += decoder.decode(chunk as Buffer, { stream: true })
      const lines = rest.split(/\r?\n/)
      rest = lines.pop()!
      lines.forEach(line)
    }
    line(rest)
  }
  if (Object.keys(message).length === 0 && finish === undefined) throw new ModelError('服务没有返回回答，请核对接口地址', ended ? 0 : 500)
  // 没有结束标记就断开，说明回答不完整。
  if (!ended && finish === undefined) throw new ModelError('回答中途断开', 500)
  const calls = Array.isArray(message.tool_calls) ? (message.tool_calls as Fields[]).filter(isFields) : []
  const { tool_calls: _, ...others } = message
  return {
    message: {
      ...others, role: 'assistant', content: typeof message.content === 'string' ? message.content : null,
      ...(calls.length === 0 ? {} : {
        tool_calls: calls.map((call, index) => {
          const made = isFields(call.function) ? call.function : {}
          return {
            ...call, id: typeof call.id === 'string' && call.id !== '' ? call.id : `call_${Date.now().toString(36)}_${index}`, type: 'function' as const,
            function: { ...made, name: typeof made.name === 'string' ? made.name : '', arguments: typeof made.arguments === 'string' ? made.arguments : JSON.stringify(made.arguments ?? {}) },
          }
        }),
      }),
    },
    usage, cut: finish === 'length',
  }
}

/** 等一会儿；中止时立刻返回。 */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal.aborted) return done()
    const end = (): void => { clearTimeout(timer); signal.removeEventListener('abort', end); done() }
    const timer = setTimeout(end, ms)
    signal.addEventListener('abort', end)
  })
}

/** 发送一次请求，返回成功的响应；失败时抛出 {@link ModelError}。 */
async function request<T>({ base, key, proxyFor }: Endpoint, path: string, body: object | undefined, signal: AbortSignal, read: (response: IncomingMessage) => Promise<T>): Promise<{ readonly value: T } | { readonly error: ModelError; readonly waitMs?: number }> {
  const url = new URL(`${base}${path}`)
  try {
    const response = await openRequest(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { accept: 'application/json, text/event-stream', ...(key === undefined || key === '' ? {} : { authorization: `Bearer ${key}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal, idleMs: IDLE_MS,
      proxy: isPrivateHost(url.hostname) ? undefined : proxyFor(url),
    })
    const { statusCode: status = 0, headers } = response
    if (status === 200) return { value: await read(response) }
    const reason = reasonOf(await readAll(response, 64 * 1024), key)
    response.destroy()
    const wait = Number(headers['retry-after'])
    const moved = status >= 300 && status < 400 ? '地址已经改变，请填写新的接口地址' : undefined
    return { error: new ModelError(`${moved ?? STATUS_TEXT[status] ?? '服务返回错误'}（HTTP ${status}）${reason === '' ? '' : `：${reason}`}`, status), ...(wait > 0 ? { waitMs: wait * 1000 } : {}) }
  } catch (error) {
    if (signal.aborted) throw error
    if (error instanceof ModelError) return { error }
    const code = (error as NodeJS.ErrnoException).code ?? ''
    return { error: new ModelError(`连接不上 ${url.host}：${NETWORK_TEXT[code] ?? (error as Error).message}`, 0) }
  }
}

/** 可以再试一次的错误：限流、服务端出错与断线。额度用完时重试没有用。 */
const isTransient = ({ status, message }: ModelError): boolean => (status === 429 && !/quota|balance|余额|额度用|欠费/i.test(message.replace(STATUS_TEXT[429]!, ''))) || status === 408 || status >= 500

/** 有的服务或模型不接受这些参数，记住后不再带上。以地址与模型名为键。 */
const quirks = new Map<string, { usage: boolean; effort: boolean }>()

/** 请模型回答一次。 */
export async function chat(endpoint: Endpoint, messages: readonly Message[], tools: readonly ToolSpec[], signal: AbortSignal, onRetry?: (reason: string) => void): Promise<Answer> {
  const name = `${endpoint.base} ${endpoint.model}`
  const quirk = quirks.get(name) ?? { usage: true, effort: false }
  quirks.set(name, quirk)
  for (let attempt = 0; ; attempt += 1) {
    const result = await request(endpoint, '/chat/completions', {
      model: endpoint.model, messages, stream: true,
      ...(tools.length === 0 ? {} : { tools: tools.map((tool) => ({ type: 'function', function: tool })) }),
      ...(quirk.usage ? { stream_options: { include_usage: true } } : {}),
      ...(quirk.effort ? { reasoning_effort: 'none' } : {}),
    }, signal, (response) => readAnswer(response, endpoint.key))
    if ('value' in result) return result.value
    const { error, waitMs } = result
    if ((error.status === 400 || error.status === 422) && quirk.usage && /stream_options/i.test(error.message)) {
      quirk.usage = false
      continue
    }
    // OpenAI 的新模型在这个接口中只有不思考时才能调用工具。
    if (error.status === 400 && !quirk.effort && /reasoning_effort/i.test(error.message)) {
      quirk.effort = true
      continue
    }
    if (attempt >= RETRIES || !isTransient(error)) throw error
    onRetry?.(error.message)
    await pause(Math.min(waitMs ?? RETRY_MS * 2 ** attempt, RETRY_MAX_MS), signal)
    signal.throwIfAborted()
  }
}

/** 服务提供的模型名。 */
export async function listModels(endpoint: Omit<Endpoint, 'model'>, signal: AbortSignal): Promise<string[]> {
  const result = await request({ ...endpoint, model: '' }, '/models', undefined, signal, (response) => readAll(response, 4 * 1024 * 1024))
  if ('error' in result) throw result.error
  let body: unknown
  try {
    body = JSON.parse(result.value)
  } catch {
    throw new ModelError('服务返回的内容不是 JSON，请核对接口地址')
  }
  const list = isFields(body) && Array.isArray(body.data) ? body.data : []
  // Gemini 的名称带有 models/ 前缀，调用时可以不写。
  const names = list.flatMap((entry) => (isFields(entry) && typeof entry.id === 'string' ? [entry.id.replace(/^models\//, '')] : []))
  if (names.length === 0) throw new ModelError('服务没有给出模型列表，请自己填写模型名')
  return [...new Set(names)].sort()
}
