/**
 * What a model changed in its copies of the problems: the banner while some
 * wait, and the window where the user reads and confirms them. Confirming
 * cannot be turned off; nothing is written without it.
 *
 * @module @muyangplus/algohone/client/drafts
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'

import type { DraftChange, InboxItem, ModelDraft, WorkbenchAction } from '../api/contract.js'
import { fetchDraft } from './api.js'
import { CodeText } from './code.js'
import { CheckIcon } from './icons.js'
import { usageText, useSender } from './send.js'

/** Files of one folder are shown as one entry when there are more than this. */
const FOLDED = 5
/** So many diffs are open at first. */
const OPEN = 4

const KIND_TEXT: Readonly<Record<DraftChange['kind'], string>> = { added: '新建', changed: '修改', deleted: '删除' }

const keyOf = ({ problem, path }: Pick<DraftChange, 'problem' | 'path'>): string => `${problem}\n${path}`

function linesText({ kind, lines }: DraftChange): string {
  if (lines === undefined) return KIND_TEXT[kind]
  if (kind !== 'changed') return `${KIND_TEXT[kind]}，${lines.added + lines.removed} 行`
  return `增加 ${lines.added} 行，删除 ${lines.removed} 行`
}

function duration({ sentAt, finishedAt }: InboxItem): string {
  const seconds = Math.max(0, Math.round((Date.parse(finishedAt ?? sentAt) - Date.parse(sentAt)) / 1000))
  return seconds < 60 ? `${seconds} 秒` : seconds < 3600 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${Math.floor(seconds / 3600)} 小时 ${Math.floor(seconds % 3600 / 60)} 分`
}

/** Files that are ticked together: one file, or a folder with many of them. */
interface Entry {
  readonly key: string
  readonly title: string
  readonly changes: readonly DraftChange[]
}

function entriesOf(changes: readonly DraftChange[]): Entry[] {
  const folders = new Map<string, DraftChange[]>()
  for (const change of changes) {
    const at = change.path.indexOf('/')
    const folder = at < 0 ? keyOf(change) : `${change.problem}\n${change.path.slice(0, at)}/`
    folders.set(folder, [...folders.get(folder) ?? [], change])
  }
  return [...folders].flatMap(([key, list]) => (list.length > FOLDED
    ? [{ key, title: key.slice(key.indexOf('\n') + 1), changes: list }]
    : list.map((change) => ({ key: keyOf(change), title: change.path, changes: [change] }))))
}

/** Banner while changes of a model wait; it opens the window. */
export function DraftBanner(): ReactElement | null {
  const { inbox, review } = useSender()
  const waiting = inbox.items.filter((item) => item.run !== undefined && item.status !== 'running' && item.run.changes > 0)
  const first = waiting[0]
  if (first?.run === undefined) return null
  return (
    <div className="aho-banner is-top" role="status">
      <span>{first.agent} {first.status === 'done' ? '做完了' : '没有做完'}「{first.label}」，改动 {first.run.changes} 个文件，还没有写入{waiting.length === 1 ? '' : `。另有 ${waiting.length - 1} 条指令的改动等你核对`}。</span>
      <button type="button" className="aho-btn primary" onClick={() => review(first)}>核对改动</button>
    </div>
  )
}

export function DraftDialog(props: {
  readonly item: InboxItem
  /** Resolves to what went wrong, or `null`. */
  readonly change: (action: Extract<WorkbenchAction, { kind: 'draft-apply' | 'draft-dismiss' }>) => Promise<string | null>
  /** Files of the problems changed. */
  readonly onWritten: () => void
  readonly onClose: () => void
}): ReactElement {
  const { item } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<ModelDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [dropping, setDropping] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  const read = async (): Promise<void> => {
    const result = await fetchDraft(item.id)
    if (result.ok) setDraft(result.value)
    else setError(result.error)
  }
  useEffect(() => { void read() }, [item.id])

  const entries = useMemo(() => entriesOf(draft?.changes ?? []), [draft])
  const problems = [...new Set((draft?.changes ?? []).map((change) => change.problem))]
  const chosen = (draft?.changes ?? []).filter((change) => !change.conflict && !left.has(keyOf(change)))
  const toggle = (changes: readonly DraftChange[], on: boolean): void => {
    const next = new Set(left)
    for (const change of changes) if (on) next.delete(keyOf(change)); else next.add(keyOf(change))
    setLeft(next)
  }
  const act = async (action: Parameters<typeof props.change>[0]): Promise<void> => {
    setBusy(true)
    const failure = await props.change(action)
    setBusy(false)
    setError(failure)
    if (action.kind === 'draft-apply') props.onWritten()
    const rest = (draft?.changes.length ?? 0) - chosen.length
    if (failure === null && (action.kind === 'draft-dismiss' || rest === 0)) dialog.current?.close()
    else if (action.kind === 'draft-apply') void read()
  }

  let opened = 0
  return (
    <dialog ref={dialog} className="aho-dialog aho-proposals" aria-labelledby="aho-draft-title" onClose={props.onClose}>
      <h2 id="aho-draft-title">核对 {item.agent} 的改动</h2>
      <p className="aho-hint">{item.label}，用时 {duration(item)}{item.run === undefined ? '' : `，${usageText(item.run)}`}</p>
      {item.summary === undefined ? null : <p className="aho-proposal-note">{item.summary}</p>}
      {error === null ? null : <p className="aho-form-error" role="alert">{error}</p>}
      {draft === null ? error === null ? <p className="aho-hint">正在读取…</p> : null : problems.map((problem) => (
        <section key={problem} className="aho-draft">
          {problems.length === 1 ? null : <h3>{problem}</h3>}
          <ul>
            {entries.filter((entry) => entry.changes[0]!.problem === problem).map(({ key, title, changes }) => {
              const free = changes.filter((change) => !change.conflict)
              const ticked = free.filter((change) => !left.has(keyOf(change))).length
              const single = changes.length === 1 ? changes[0]! : undefined
              const isOpen = single?.diff !== undefined && !/^(?:data|sample)\//.test(single.path) && opened++ < OPEN
              return (
                <li key={key}>
                  <div className="aho-draft-head">
                    <label className="aho-check">
                      <input
                        type="checkbox" checked={ticked > 0} disabled={busy || free.length === 0}
                        ref={(box) => { if (box !== null) box.indeterminate = ticked > 0 && ticked < free.length }}
                        onChange={() => toggle(free, ticked < free.length)}
                      />
                      <strong>{title}</strong>
                    </label>
                    <span className="aho-hint">{single === undefined ? `${changes.length} 个文件` : linesText(single)}</span>
                  </div>
                  {free.length === changes.length ? null : <p className="aho-warn">{single === undefined ? `其中 ${changes.length - free.length} 个文件` : '模型开始以后你'}{single === undefined ? '在模型开始以后被你改过，不能写入' : '改过这个文件，不能写入。需要的部分请自己复制'}。</p>}
                  {single !== undefined ? <DiffOf change={single} open={isOpen} /> : (
                    <details className="aho-diff"><summary>查看各个文件</summary>
                      <ul>{changes.map((change) => <li key={change.path}><span>{change.path}</span> <span className="aho-hint">{linesText(change)}</span><DiffOf change={change} open={false} /></li>)}</ul>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {draft?.checks.map((check) => (
        <p key={check.problem} className={check.ok ? 'aho-ok' : 'aho-warn'}>{draft.checks.length === 1 ? '' : `${check.problem}：`}副本中{check.message}。</p>
      ))}
      <div className="aho-form-actions aho-proposal-actions">
        <button
          type="button" className={dropping ? 'aho-btn danger is-confirm' : 'aho-btn danger'} disabled={busy || draft === null} onBlur={() => setDropping(false)}
          onClick={() => { if (dropping) void act({ kind: 'draft-dismiss', id: item.id }); else setDropping(true) }}
        >
          {dropping ? '确认全部丢弃？' : '全部不要'}
        </button>
        <button type="button" className="aho-btn" onClick={() => dialog.current?.close()}>以后再看</button>
        <button type="button" className="aho-btn primary" disabled={busy || chosen.length === 0} onClick={() => void act({ kind: 'draft-apply', id: item.id, files: chosen.map(({ problem, path }) => ({ problem, path })) })}>
          <CheckIcon size={13} />写入勾选的 {chosen.length} 个文件
        </button>
      </div>
    </dialog>
  )
}

function DiffOf(props: { readonly change: DraftChange; readonly open: boolean }): ReactElement {
  const { diff } = props.change
  if (diff === undefined) return <p className="aho-hint">不是文字文件，或内容过长，不显示差异。</p>
  return <details className="aho-diff" open={props.open}><summary>查看改动</summary><CodeText className="aho-pre" text={diff} language="diff" /></details>
}
