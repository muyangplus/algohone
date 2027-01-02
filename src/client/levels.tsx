/**
 * Difficulties of a HOJ connection: which one of the site each local
 * difficulty becomes. A site can change the ones HOJ comes with.
 *
 * @module @muyangplus/algohone/client/levels
 */
import { useState } from 'react'
import type { ReactElement } from 'react'

import { DEFAULT_OJ_LEVELS } from '../api/contract.js'
import type { OjProfile } from '../api/contract.js'
import { MAX_DIFFICULTY } from '../api/pick.js'
import { PlusIcon } from './icons.js'
import type { RunAction } from './shared.js'

/** One row as typed. */
interface Row {
  readonly level: string
  readonly name: string
  readonly upTo: string
}

const rowsOf = ({ levels = DEFAULT_OJ_LEVELS }: OjProfile): Row[] => levels.map(({ level, name, upTo }) => ({ level: String(level), name, upTo: String(upTo) }))

/** Shows nothing for an OJ other than HOJ. Mount it with a key that changes with what is saved. */
export function LevelMap({ profile, disabled, run }: { readonly profile: OjProfile; readonly disabled: boolean; readonly run: RunAction }): ReactElement | null {
  const [rows, setRows] = useState<readonly Row[]>(() => rowsOf(profile))
  if (profile.kind !== 'hoj') return null
  const changed = JSON.stringify(rows) !== JSON.stringify(rowsOf(profile))
  const save = (levels: readonly Row[] | null): void => {
    void run(`oj-levels:${profile.id}`, `保存难度档位 ${profile.name}`, {
      kind: 'oj-levels-save', id: profile.id,
      levels: levels?.map(({ level, name, upTo }) => ({ level: level.trim() === '' ? NaN : Number(level), name, upTo: Number(upTo) })) ?? null,
    })
  }
  const change = (index: number, part: Partial<Row>): void => setRows(rows.map((row, at) => (at === index ? { ...row, ...part } : row)))
  const field = (index: number, key: keyof Row, label: string): ReactElement => (
    <input className="aho-input" aria-label={`第 ${index + 1} 档的${label}`} value={rows[index]![key]} disabled={disabled} inputMode={key === 'name' ? 'text' : 'decimal'} onChange={(event) => change(index, { [key]: event.target.value })} />
  )
  return (
    <section className="aho-section">
      <div className="aho-section-head">
        <h3>难度档位</h3>
        <span className="aho-row">
          {profile.levels === undefined ? null : <button type="button" className="aho-btn ghost" disabled={disabled} onClick={() => save(null)}>恢复默认</button>}
          <button type="button" className={changed ? 'aho-btn primary' : 'aho-btn'} disabled={disabled || !changed} onClick={() => save(rows)}>保存</button>
        </span>
      </div>
      <table className="aho-language-map is-levels">
        <thead>
          <tr><th>本地难度</th><th>HOJ 的数值</th><th>HOJ 显示的名称</th></tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              <td className="is-number">
                <span className="aho-row">{index === 0 ? '1' : `高于 ${rows[index - 1]!.upTo}`} 到 {field(index, 'upTo', '最高本地难度')}</span>
              </td>
              <td className="is-number">{field(index, 'level', '数值')}</td>
              <td>
                <span className="aho-row">
                  {field(index, 'name', '名称')}
                  {rows.length === 1 ? null : <button type="button" className="aho-btn ghost" disabled={disabled} onClick={() => setRows(rows.filter((_, at) => at !== index))}>移除</button>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="aho-row">
        <button type="button" className="aho-btn small" disabled={disabled} onClick={() => setRows([...rows, { level: String(rows.length), name: '', upTo: String(MAX_DIFFICULTY) }])}><PlusIcon size={13} />添加档位</button>
      </div>
      <p className="aho-hint">HOJ 默认有简单、中等、困难三档。网站改过档位时，按 HOJ 题目编辑页的下拉框填写。名称只用来对照，不会上传。</p>
    </section>
  )
}
