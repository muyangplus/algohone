/**
 * Settings of one model API on the Environments page.
 *
 * @module @muyangplus/algohone/client/models
 */
import { useContext, useEffect, useState } from 'react'
import type { ReactElement } from 'react'

import { MODEL_PROVIDERS, needsKey } from '../api/contract.js'
import type { ActionOutcome, ModelEntry, ModelProvider } from '../api/contract.js'
import { RememberBlocked, RememberCheck } from './credential.js'
import { TrashIcon } from './icons.js'
import { DetailHead } from './layout.js'
import type { Tone } from './layout.js'
import { isUsable, usageText } from './send.js'
import type { RunAction } from './shared.js'

const PROVIDERS = Object.keys(MODEL_PROVIDERS) as ModelProvider[]

/** What to fill in where the address alone does not say it. */
const NOTES: Readonly<Partial<Record<ModelProvider, string>>> = {
  qwen: '密钥要与地址属于同一个地域。控制台给出含业务空间的新地址时，改用那个地址。',
  openai: '较新的模型在这个接口中使用工具时不能思考，效果可能不如在 Codex 中使用。',
  gemini: '国内网络需要代理，在「更新」页的设置中填写。',
  ollama: '先用 ollama pull 下载支持工具调用的模型，并把上下文长度调到 6.4 万以上。本机使用不需要密钥。',
  custom: '服务需要兼容 OpenAI 的 Chat Completions 接口，并支持工具调用。地址填到 /chat/completions 之前为止。',
}

export function modelTone(entry: ModelEntry): Tone {
  return !isUsable(entry) ? 'warn' : entry.checked === undefined ? 'off' : entry.checked.ok ? 'ok' : 'warn'
}

export function modelStatus(entry: ModelEntry): string {
  return !isUsable(entry) ? '没有密钥' : entry.checked === undefined ? '没有测试' : entry.checked.ok ? '可以使用' : '不能使用'
}

/** Form of one model; without `entry` a new one. Give it a `key` of its own per entry. */
export function ModelDetail(props: {
  readonly entry: ModelEntry | undefined
  readonly models: readonly ModelEntry[]
  readonly disabled: boolean
  readonly run: RunAction
  /** Receives the id of a saved model, or nothing after one was removed. */
  readonly onDone: (id: string | undefined) => void
}): ReactElement {
  const { entry, run, disabled } = props
  const blocked = useContext(RememberBlocked) !== null
  const [provider, setProvider] = useState<ModelProvider>(entry?.provider ?? 'deepseek')
  const [name, setName] = useState(entry?.name ?? freeName(MODEL_PROVIDERS.deepseek.label, props.models))
  const [base, setBase] = useState<string>(entry?.base ?? MODEL_PROVIDERS.deepseek.base)
  const [model, setModel] = useState<string>(entry?.model ?? MODEL_PROVIDERS.deepseek.models[0])
  const [key, setKey] = useState('')
  const [wanted, setRemember] = useState(entry === undefined || entry.key !== 'memory')
  const [known, setKnown] = useState<readonly string[] | null>(null)
  const [message, setMessage] = useState<{ readonly text: string; readonly ok: boolean } | null>(null)
  const [removing, setRemoving] = useState(false)
  useEffect(() => {
    if (!removing) return undefined
    const timer = setTimeout(() => setRemoving(false), 5000)
    return () => clearTimeout(timer)
  }, [removing])

  const choose = (next: ModelProvider): void => {
    const { label, base: address, models } = MODEL_PROVIDERS[next]
    // What the user wrote stays; what came from the previous choice does not.
    if (name === '' || name.startsWith(MODEL_PROVIDERS[provider].label)) setName(freeName(label, props.models.filter((other) => other.id !== entry?.id)))
    setProvider(next)
    setBase(address)
    setModel(models[0] ?? '')
    setKnown(null)
  }

  const act = async (title: string, action: Parameters<RunAction>[2]): Promise<ActionOutcome | undefined> => {
    let answer: ActionOutcome | undefined
    const ok = await run('model', title, action, (outcome) => { answer = outcome })
    setMessage({ text: answer?.message ?? '没有成功，原因见面板底部的输出', ok })
    return ok ? answer : undefined
  }
  const save = async (): Promise<void> => {
    const remember = !blocked && wanted
    const saved = await act(`保存 ${name}`, { kind: 'model-save', profile: { ...(entry === undefined ? {} : { id: entry.id }), provider, name, base, model }, ...(key === '' ? {} : { key }), remember })
    if (saved?.id === undefined) return
    setKey('')
    const note = saved.message === '已保存' ? '' : saved.message
    await act(`测试 ${name}`, { kind: 'model-test', id: saved.id })
    if (note !== '') setMessage((now) => (now === null ? now : { ...now, text: `${note}。${now.text}` }))
    props.onDone(saved.id)
  }

  const changed = entry === undefined || key !== '' || provider !== entry.provider || name !== entry.name || base !== entry.base || model !== entry.model || !blocked && wanted !== (entry.key === 'remembered')
  const suggestions = known ?? MODEL_PROVIDERS[provider].models
  const shown = message ?? (entry?.checked === undefined ? null : { text: entry.checked.message, ok: entry.checked.ok })
  return (
    <>
      <DetailHead title={entry?.name ?? '添加模型 API'} note={entry === undefined ? '不装 agent，用自己的密钥让模型出题、改题、写题解' : modelStatus(entry)}>
        {entry === undefined ? null : (
          <>
            <button type="button" className="aho-btn" disabled={disabled || !isUsable(entry)} onClick={() => void act(`测试 ${entry.name}`, { kind: 'model-test', id: entry.id })}>连接测试</button>
            <button
              type="button" className={removing ? 'aho-btn danger is-confirm' : 'aho-btn danger'} disabled={disabled}
              onClick={() => { if (removing) void act(`移除 ${entry.name}`, { kind: 'model-delete', id: entry.id }).then((done) => { if (done !== undefined) props.onDone(undefined) }); else setRemoving(true) }}
            >
              <TrashIcon size={13} />{removing ? '确认移除' : '移除'}
            </button>
          </>
        )}
      </DetailHead>
      {shown === null || shown.ok && shown.text === '可以使用' ? null : <p className={shown.ok ? 'aho-ok' : 'aho-form-error'} role="status">{shown.text}</p>}
      <section className="aho-section">
        <h3>接口</h3>
        <form className="aho-form aho-model-form" onSubmit={(event) => { event.preventDefault(); if (!disabled) void save() }}>
          <div className="aho-form-grid">
            <label className="aho-field">
              <span>服务商</span>
              <select className="aho-select" value={provider} onChange={(event) => choose(event.target.value as ModelProvider)}>
                {PROVIDERS.map((id) => <option key={id} value={id}>{MODEL_PROVIDERS[id].label}</option>)}
              </select>
            </label>
            <label className="aho-field">
              <span>名称</span>
              <input className="aho-input" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          </div>
          <label className="aho-field">
            <span>接口地址</span>
            <input className="aho-input" value={base} spellCheck={false} placeholder="https://example.com/v1" onChange={(event) => setBase(event.target.value)} />
          </label>
          <label className="aho-field">
            <span>API 密钥{needsKey(provider) ? '' : '（可选）'}</span>
            <input className="aho-input" type="password" autoComplete="off" value={key} placeholder={entry === undefined || entry.key === 'none' ? '' : '已保存，不修改时留空'} onChange={(event) => setKey(event.target.value)} />
          </label>
          <div className="aho-fields is-model">
            <label className="aho-field">
              <span>模型</span>
              <input className="aho-input" list="aho-model-names" value={model} spellCheck={false} onChange={(event) => setModel(event.target.value)} />
              <datalist id="aho-model-names">{suggestions.map((id) => <option key={id} value={id} />)}</datalist>
            </label>
            <button
              type="button" className="aho-btn" disabled={disabled || base.trim() === ''}
              onClick={() => void act('读取模型列表', { kind: 'model-list', ...(entry === undefined ? {} : { id: entry.id }), base, ...(key === '' ? {} : { key }) }).then((answer) => {
                if (answer?.models === undefined) return
                setKnown(answer.models)
                setMessage({ text: `有 ${answer.models.length} 个模型，清空「模型」一栏后可以选择`, ok: true })
              })}
            >
              读取列表
            </button>
          </div>
          {NOTES[provider] === undefined ? null : <p className="aho-hint">{NOTES[provider]}</p>}
          <RememberCheck what="密钥" label="记住密钥，加密后保存在这台电脑上" checked={wanted} onChange={setRemember} />
          <p className="aho-hint">不勾选时只留在内存，关闭面板后要重新填写。密钥不写入题目目录、日志和 git。</p>
          <div className="aho-row"><button type="submit" className="aho-btn primary" disabled={disabled || !changed || [name, base, model].some((text) => text.trim() === '')}>保存并测试</button></div>
        </form>
      </section>
      <section className="aho-section">
        <h3>用量</h3>
        <p className="aho-text">{entry === undefined || entry.usage.input + entry.usage.output === 0 ? '本月还没有使用。' : `本月${entry.usage.runs === 0 ? '只做过连接测试' : ` ${entry.usage.runs} 次`}，${usageText(entry.usage)}。`}费用由服务商向你收取。</p>
        <p className="aho-hint">在题目页、新建题目等处点击发送，接收者选它。模型只能读写题目的副本，运行算砚的检查与评测，不能执行其他命令。它写的程序会在这台电脑上编译运行，没有隔离。</p>
      </section>
    </>
  )
}

/** A name no other model has. */
function freeName(label: string, models: readonly ModelEntry[]): string {
  const taken = new Set(models.map((model) => model.name))
  let name = label
  for (let count = 2; taken.has(name); count += 1) name = `${label} ${count}`
  return name
}
