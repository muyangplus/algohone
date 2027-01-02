/**
 * Environments page: connect the skill and the MCP server to each agent, install the DeepSeek Harness plugin, or fill in
 * the models that the panel calls itself.
 *
 * @module @muyangplus/algohone/client/environments
 */
import { Fragment, useEffect, useState } from 'react'
import type { ReactElement } from 'react'

import type { EnvironmentEntry, EnvironmentPart, EnvironmentScope, WorkbenchState } from '../api/contract.js'
import { CheckIcon, PlugIcon, TrashIcon } from './icons.js'
import { DetailHead, Dot, SplitView } from './layout.js'
import type { Tone } from './layout.js'
import { ModelDetail, modelStatus, modelTone } from './models.js'
import { SecretsDetail, secretsStatus, secretsTone } from './secrets.js'
import { copyText } from './shared.js'
import type { RunAction } from './shared.js'

/** Every part of the system the agent can have, with its name. */
function rowsOf(entry: EnvironmentEntry): readonly { readonly name: string; readonly part: EnvironmentPart }[] {
  if (entry.agent === 'dsh') return [{ name: '插件', part: entry.plugin }]
  return [
    { name: '技能', part: entry.skill },
    { name: 'MCP 服务', part: entry.mcp },
    ...(entry.panel === undefined ? [] : [{ name: '内置面板', part: entry.panel }]),
  ]
}

function partsOf(entry: EnvironmentEntry): readonly EnvironmentPart[] {
  return rowsOf(entry).map(({ part }) => part)
}

/** Version installed through the agent's own plugin or extension mechanism, which this page does not manage. */
function nativeOf(entry: EnvironmentEntry): string | undefined {
  return entry.agent === 'dsh' ? undefined : entry.native
}

/** Whether this system is already available to the agent through any route. */
export function isConnected(entry: EnvironmentEntry): boolean {
  const installed = (part: EnvironmentPart): boolean => part.state === 'current' || part.state === 'outdated'
  return nativeOf(entry) !== undefined || partsOf(entry).some(installed)
}

/** Readable status of one installed half. */
function partLabel(part: EnvironmentPart): string {
  if (part.state === 'current') return '已安装'
  if (part.state === 'outdated') return part.version === undefined ? '可更新' : `可更新（v${part.version}）`
  if (part.state === 'foreign') return '同名内容来源不明'
  if (part.state === 'unreadable') return '配置无法解析'
  return '未安装'
}

/** Whether every half, some, or none of the system is installed for the agent. */
export function environmentTone(entry: EnvironmentEntry): Tone {
  if (nativeOf(entry) !== undefined || partsOf(entry).every((part) => part.state === 'current')) return 'ok'
  return partsOf(entry).every((part) => part.state === 'absent') ? 'off' : 'warn'
}

/** Short status of one agent for lists. */
export function environmentStatus(entry: EnvironmentEntry): string {
  const states = partsOf(entry).map((part) => part.state)
  if (states.includes('foreign') || states.includes('unreadable')) return '需要处理'
  if (states.includes('outdated')) return '可更新'
  if (environmentTone(entry) === 'ok') return '已接入'
  return isConnected(entry) ? '部分接入' : '未接入'
}

/** List entry of the check of this computer, next to the agents. */
const LOCAL_TOOLS = 'local-tools'

/** List entry of the passwords and keys that are remembered. */
const SECRETS = 'secrets'

/** List entries of the models start with this; `model:` alone adds one. */
const MODEL = 'model:'

/** List entry of every other program that speaks MCP. */
const OTHER_CLIENTS = 'other-clients'

/** How the programs that are set up by hand write a server into their settings. */
const SNIPPETS: readonly { readonly name: string; readonly note: string; readonly of: (server: object) => object }[] = [
  { name: '通用写法', note: 'Claude 桌面版、Trae、Junie 等，使用 mcpServers 的软件', of: (server) => ({ mcpServers: { algohone: server } }) },
  { name: 'VS Code', note: '工作区的 .vscode/mcp.json 或用户级 MCP 配置', of: (server) => ({ servers: { algohone: { type: 'stdio', ...server } } }) },
  { name: 'Zed', note: 'settings.json', of: (server) => ({ context_servers: { algohone: server } }) },
]

/** Settings to copy for a program that this page cannot connect itself. */
function OtherClients(props: { readonly root: string }): ReactElement {
  const [copied, setCopied] = useState<{ readonly name: string; readonly ok: boolean } | null>(null)
  // These programs start the server from a directory of their own, so the workbench root has to be named.
  const server = { command: 'npx', args: ['-y', '@muyangplus/algohone', 'mcp'], env: { AHO_ROOT: props.root } }
  return (
    <>
      <DetailHead title="其他 MCP 客户端" note="复制配置，自己粘贴" />
      <p className="aho-text">列表中没有的软件，只要支持本地（stdio）MCP 服务就能接入。把下面的内容合并到它的 MCP 配置中，再重新打开它。</p>
      {SNIPPETS.map(({ name, note, of }) => {
        const text = JSON.stringify(of(server), null, 2)
        return (
          <section key={name} className="aho-section">
            <div className="aho-section-head">
              <h3>{name}</h3>
              <button type="button" className="aho-btn small" onClick={() => void copyText(text).then((ok) => setCopied({ name, ok }))}>{copied?.name === name && copied.ok ? '已复制' : '复制'}</button>
            </div>
            <p className="aho-hint">{note}</p>
            {copied?.name === name && !copied.ok ? <p className="aho-warn" role="status">浏览器不允许自动复制，请选中下面的文字复制。</p> : null}
            <pre className="aho-instruction" tabIndex={0} aria-label={`${name}的配置`}>{text}</pre>
          </section>
        )
      })}
      <p className="aho-hint">需要 Node.js 20 或更新的版本，第一次启动要联网下载。没有安装技能时，模型会用 algohone_guide 工具读取出题规范；软件本身不能读写文件时，只能查看、检查与打包已有的题目。</p>
    </>
  )
}

/** Environments tab: connect the skill and the MCP server to each agent. */
export function EnvironmentsTab(props: {
  readonly state: WorkbenchState
  readonly busy: string | null
  readonly run: RunAction
}): ReactElement {
  const [scope, setScope] = useState<EnvironmentScope>('user')
  const [agent, setAgent] = useState<string>(props.state.secrets.status === 'open' ? LOCAL_TOOLS : SECRETS)
  const [pendingRemove, setPendingRemove] = useState<string | null>(null)
  const disabled = props.busy !== null
  const entries = props.state.environments.filter((entry) => entry.scope === scope)
  const hasProject = props.state.environments.some((entry) => entry.scope === 'project')

  useEffect(() => {
    if (pendingRemove === null) return undefined
    const timer = setTimeout(() => setPendingRemove(null), 5000)
    return () => clearTimeout(timer)
  }, [pendingRemove])

  const remove = (entry: EnvironmentEntry): void => {
    if (pendingRemove !== entry.agent) {
      setPendingRemove(entry.agent)
      return
    }
    setPendingRemove(null)
    void props.run(`env:${entry.agent}`, `卸载 ${entry.label}`, { kind: 'env-uninstall', agent: entry.agent, scope })
  }

  const { models } = props.state
  const onModel = agent.startsWith(MODEL)
  const model = onModel ? models.find((candidate) => MODEL + candidate.id === agent) : undefined
  const entry = onModel || agent === LOCAL_TOOLS || agent === SECRETS || agent === OTHER_CLIENTS ? undefined : entries.find((candidate) => candidate.agent === agent) ?? entries[0]
  const native = entry === undefined ? undefined : nativeOf(entry)
  const parts = entry === undefined ? [] : partsOf(entry)
  const installed = parts.some((part) => part.state === 'current' || part.state === 'outdated')
  const blocked = parts.filter((part) => part.state === 'foreign' || part.state === 'unreadable')
  const complete = parts.every((part) => part.state === 'current')

  return (
    <SplitView
      label="环境列表"
      items={[{ key: LOCAL_TOOLS, title: '本机编译环境', meta: '体检' }, {
        key: SECRETS, title: '保存的密码', meta: <><Dot tone={secretsTone(props.state.secrets)} />{secretsStatus(props.state.secrets)}</>,
      }, ...models.map((candidate, index) => ({
        key: MODEL + candidate.id,
        title: candidate.name,
        meta: <><Dot tone={modelTone(candidate)} />{modelStatus(candidate)}</>,
        ...(index === 0 ? { heading: '模型 API' } : {}),
      })), { key: MODEL, title: '＋ 添加模型 API', ...(models.length === 0 ? { heading: '模型 API' } : {}) }, ...entries.map((candidate, index) => ({
        ...(index === 0 ? { heading: 'agent' } : {}),
        key: candidate.agent,
        title: candidate.label,
        meta: <><Dot tone={environmentTone(candidate)} />{environmentStatus(candidate)}</>,
      })), { key: OTHER_CLIENTS, title: '其他 MCP 客户端', meta: '复制配置' }]}
      selected={entry?.agent ?? (onModel && model === undefined ? MODEL : agent)}
      onSelect={(key) => { setAgent(key); setPendingRemove(null) }}
      top={(
        <div className="aho-list-top">
          <select
            className="aho-select"
            aria-label="安装范围"
            value={scope}
            disabled={disabled}
            onChange={(event) => {
              setScope(event.target.value === 'project' ? 'project' : 'user')
              setPendingRemove(null)
            }}
          >
            <option value="user">当前用户的所有项目</option>
            {hasProject ? <option value="project">仅当前工作台目录</option> : null}
          </select>
        </div>
      )}
    >
      {onModel ? (
        <ModelDetail
          key={model?.id ?? MODEL} entry={model} models={models} disabled={disabled} run={props.run}
          onDone={(id) => setAgent(id === undefined ? LOCAL_TOOLS : MODEL + id)}
        />
      ) : agent === SECRETS ? <SecretsDetail secrets={props.state.secrets} disabled={disabled} run={props.run} />
        : agent === OTHER_CLIENTS ? <OtherClients root={props.state.root} /> : entry === undefined ? (
        <>
          <DetailHead title="本机编译环境">
            <button type="button" className="aho-btn primary" disabled={disabled} onClick={() => void props.run('doctor', '环境体检', { kind: 'doctor' })}>
              <CheckIcon size={13} />开始体检
            </button>
          </DetailHead>
          <p className="aho-text">实际运行一次 Python、g++、静态编译、testlib 与 XeLaTeX，不能用的给出修复方法。不会安装任何东西。</p>
        </>
      ) : (
        <>
          <DetailHead title={entry.label} note={environmentStatus(entry)}>
            {native !== undefined || complete ? null : (
              <button
                type="button"
                className="aho-btn primary"
                disabled={disabled || blocked.length > 0}
                onClick={() => void props.run(`env:${entry.agent}`, `接入 ${entry.label}`, { kind: 'env-install', agent: entry.agent, scope })}
              >
                <PlugIcon size={13} />{parts.some((part) => part.state === 'outdated') ? '更新' : '接入'}
              </button>
            )}
            {installed ? (
              <button
                type="button"
                className={pendingRemove === entry.agent ? 'aho-btn danger is-confirm' : 'aho-btn danger'}
                disabled={disabled}
                onClick={() => remove(entry)}
              >
                <TrashIcon size={13} />{pendingRemove === entry.agent ? '确认卸载' : '卸载'}
              </button>
            ) : null}
          </DetailHead>
          {native === undefined ? null : <p className="aho-text">已通过插件或扩展安装 v{native}</p>}
          <dl className="aho-kv is-roomy">
            {rowsOf(entry).map(({ name, part }) => (
              <Fragment key={name}>
                <dt>{name}</dt>
                <dd>{partLabel(part)}<code className="aho-path">{part.path}</code></dd>
              </Fragment>
            ))}
          </dl>
          {blocked.length === 0 ? null : (
            <div className="aho-banner is-warn">
              <span>{blocked.map((part) => part.path).join('、')} 不是由本系统写入或无法解析，请手工处理后刷新。</span>
            </div>
          )}
          {entry.agent === 'dsh' ? (
            <>
              <p className="aho-hint">插件包含技能、会话工具与侧边栏面板，由 dsh 命令安装，需要联网。接入、更新或卸载后，重启 DeepSeek Harness 生效。</p>
              {pendingRemove === entry.agent && props.state.host === 'dsh' ? <p className="aho-hint">你正在它里面使用面板。卸载并重启后，侧边栏中不再有「算砚」，题目与设置不会删除。</p> : null}
              {complete ? null : <p className="aho-hint">也可以在终端里运行：<code className="aho-code">{entry.command}</code></p>}
            </>
          ) : <p className="aho-hint">技能提供出题流程，MCP 提供可直接调用的工具。安装后需要重新打开 agent 会话。</p>}
        </>
      )}
    </SplitView>
  )
}
