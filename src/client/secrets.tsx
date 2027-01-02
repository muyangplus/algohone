/**
 * The passwords and API keys the workbench remembers: entering, setting and removing the master password.
 *
 * @module @muyangplus/algohone/client/secrets
 */
import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'

import type { SecretsState } from '../api/contract.js'
import { TrashIcon } from './icons.js'
import { DetailHead } from './layout.js'
import type { Tone } from './layout.js'
import type { RunAction } from './shared.js'

const MIN_PASSWORD = 8

export function secretsTone(secrets: SecretsState): Tone {
  return secrets.status === 'broken' || secrets.status === 'locked' || secrets.waiting > 0 && !secrets.moving ? 'warn' : secrets.count === 0 && !secrets.master ? 'off' : 'ok'
}

export function secretsStatus(secrets: SecretsState): string {
  if (secrets.status === 'broken') return '需要处理'
  if (secrets.status === 'locked') return '已锁定'
  return secrets.master ? '已设主密码' : secrets.count === 0 ? '没有' : `${secrets.count} 个`
}

function PasswordField(props: { readonly label: string; readonly value: string; readonly onChange: (value: string) => void }): ReactElement {
  return (
    <label className="aho-field">
      <span>{props.label}</span>
      <input className="aho-input" type="password" autoComplete="off" value={props.value} onChange={(event) => props.onChange(event.target.value)} />
    </label>
  )
}

/** Asks for the master password, and leads to the page that deals with damaged files. */
export function SecretsBanner(props: {
  readonly secrets: SecretsState
  readonly disabled: boolean
  readonly run: RunAction
  /** Open the page with the other settings; left out when it is already open. */
  readonly onManage: (() => void) | undefined
}): ReactElement | null {
  const { secrets, run, onManage } = props
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const manage = onManage === undefined ? null : <button type="button" className="aho-btn ghost" onClick={onManage}>{secrets.status === 'locked' ? '忘记了' : '去处理'}</button>
  if (secrets.status === 'broken') {
    return onManage === undefined ? null : <div className="aho-banner is-warn is-top" role="alert"><span>保存的密码与密钥解不开。</span>{manage}</div>
  }
  if (secrets.status !== 'locked') return null
  const unlock = async (): Promise<void> => {
    setPassword('')
    setError('')
    let message = ''
    if (!await run('secrets', '解锁保存的密码', { kind: 'secrets-unlock', password }, (outcome) => { message = outcome.message })) setError(message || '没有解锁，主密码可能不正确')
  }
  return (
    <form className="aho-banner is-warn is-top aho-unlock" onSubmit={(event) => { event.preventDefault(); void unlock() }}>
      <span>{error === '' ? '保存的密码与密钥已锁定，输入主密码后才能自动登录 OJ 或使用模型 API。' : <span role="alert">{error}</span>}</span>
      <input className="aho-input" type="password" autoComplete="off" aria-label="主密码" placeholder="主密码" value={password} onChange={(event) => setPassword(event.target.value)} />
      <button type="submit" className="aho-btn" disabled={props.disabled || password === ''}>解锁</button>
      {manage}
    </form>
  )
}

/** Detail page of the remembered passwords and keys. */
export function SecretsDetail(props: { readonly secrets: SecretsState; readonly disabled: boolean; readonly run: RunAction }): ReactElement {
  const { secrets, disabled } = props
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [clearing, setClearing] = useState(false)
  const [message, setMessage] = useState<{ readonly text: string; readonly ok: boolean } | null>(null)
  useEffect(() => {
    if (!clearing) return undefined
    const timer = setTimeout(() => setClearing(false), 5000)
    return () => clearTimeout(timer)
  }, [clearing])

  const act = async (title: string, action: Parameters<RunAction>[2]): Promise<void> => {
    setMessage(null)
    let text = ''
    const ok = await props.run('secrets', title, action, (outcome) => { text = outcome.message })
    setMessage({ text: text || '没有成功，原因见面板底部的输出', ok })
    if (!ok) return
    setCurrent('')
    setPassword('')
    setAgain('')
  }
  const problem = password !== '' && password.length < MIN_PASSWORD ? `主密码至少要 ${MIN_PASSWORD} 个字符。` : again !== '' && password !== again ? '两次输入的主密码不同。' : ''
  const ready = password.length >= MIN_PASSWORD && password === again
  const usable = secrets.status === 'open'
  return (
    <>
      <DetailHead title="保存的密码" note="勾选「记住」的 OJ 密码与模型 API 密钥，由算砚加密后保存" />
      {message === null ? null : <p className={message.ok ? 'aho-ok' : 'aho-form-error'} role="status">{message.text}</p>}
      {secrets.status !== 'broken' ? null : (
        <div className="aho-banner is-warn"><span>数据目录中的 secrets.json 已损坏，或 secrets.key 丢失，保存的内容解不开。有备份时把这两个文件一起放回去，再刷新面板；没有时请清空，再重新填写。</span></div>
      )}
      {secrets.waiting === 0 ? null : (
        <div className={secrets.moving ? 'aho-banner' : 'aho-banner is-warn'}>
          <span>
            {secrets.moving ? `正在把 ${secrets.waiting} 个密码从操作系统转移过来，系统可能会弹窗请你允许。`
              : secrets.status === 'locked' ? `有 ${secrets.waiting} 个密码还由操作系统保管，解锁后会转移过来。`
                : `有 ${secrets.waiting} 个密码还由操作系统保管${secrets.moveError === undefined ? '' : `，没有转移成功：${secrets.moveError}`}。`}
          </span>
          {secrets.moving || !usable ? null : <button type="button" className="aho-btn" disabled={disabled} onClick={() => void act('转移密码', { kind: 'secrets-move' })}>重新转移</button>}
        </div>
      )}
      <p className="aho-text">
        {secrets.status === 'broken' ? '' : `保存了 ${secrets.count} 个。`}
        {secrets.master ? '打开面板后要输入一次主密码才能使用。' : '没有设置主密码，不用输入就能使用。解密用的钥匙与密文都在数据目录中，能读取整个目录的人或程序可以解开。'}
      </p>
      {!usable ? null : (
        <section className="aho-section">
          <h3>{secrets.master ? '更改主密码' : '设置主密码'}</h3>
          <p className="aho-hint">设置后，数据目录被整个拷走也难以解开，代价是每次打开面板都要输入一次。不能防止解锁后以你的身份运行的恶意程序。忘记主密码只能清空，再重新填写各个密码。</p>
          <form className="aho-form" onSubmit={(event) => { event.preventDefault(); if (ready) void act(secrets.master ? '更改主密码' : '设置主密码', { kind: 'secrets-protect', password, ...(secrets.master ? { current } : {}) }) }}>
            {secrets.master ? <PasswordField label="现在的主密码" value={current} onChange={setCurrent} /> : null}
            <div className="aho-form-grid">
              <PasswordField label="新的主密码" value={password} onChange={setPassword} />
              <PasswordField label="再输入一次" value={again} onChange={setAgain} />
            </div>
            {problem === '' ? null : <p className="aho-form-error" role="status">{problem}</p>}
            <div className="aho-row">
              <button type="submit" className="aho-btn primary" disabled={disabled || !ready || secrets.master && current === ''}>{secrets.master ? '更改' : '设置'}</button>
              {secrets.master ? <button type="button" className="aho-btn" disabled={disabled || current === ''} onClick={() => void act('取消主密码', { kind: 'secrets-unprotect', current })}>取消主密码</button> : null}
            </div>
          </form>
        </section>
      )}
      {usable && secrets.count === 0 && !secrets.master ? null : (
        <section className="aho-section">
          <h3>清空</h3>
          <p className="aho-hint">删除这里保存的全部 OJ 密码、模型 API 密钥与主密码。OJ 连接与模型 API 的其他设置不变。</p>
          <div className="aho-row">
            <button type="button" className={clearing ? 'aho-btn danger is-confirm' : 'aho-btn danger'} disabled={disabled} onClick={() => { if (clearing) { setClearing(false); void act('清空保存的密码', { kind: 'secrets-reset' }) } else setClearing(true) }}>
              <TrashIcon size={13} />{clearing ? '确认清空' : '清空'}
            </button>
          </div>
        </section>
      )}
    </>
  )
}
