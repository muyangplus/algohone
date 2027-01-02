/**
 * The AlgoHone native main-column panel (React).
 *
 * The shell mounts this page as the keyed `main` occupant selected by the
 * sidebar row, so it owns only its content: the column geometry, the row
 * button and the active highlight stay with the shell. All copy is Chinese and
 * every failure — transport, host envelope, or a render crash — is shown inside
 * the panel, never thrown into the GUI boot path.
 *
 * @module @muyangplus/algohone/client/panel
 */
import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ErrorInfo, ReactElement, ReactNode } from 'react'

import type { CodeTheme, PublishJob, SidebarSettings, WorkbenchState } from '../api/contract.js'
import { BatchJobBar, isActive, useBatch } from './batch.js'
import { fetchPublishJob, fetchState, importPackage, runAction } from './api.js'
import { ContestsTab } from './contests.js'
import { EnvironmentsTab, isConnected } from './environments.js'
import { outputPrompt } from './flow.js'
import { GitPage, useGit } from './git.js'
import { Guide } from './guide.js'
import { HelpTab } from './help.js'
import { BranchIcon, DashboardIcon, DownloadIcon, HelpIcon, HomeIcon, ListIcon, PlugIcon, RefreshIcon, SidebarIcon, TemplateIcon, TrophyIcon } from './icons.js'
import type { GlyphProps } from './icons.js'
import { Highlight, useTicks } from './layout.js'
import { EMBEDDER, tellLocation } from './embed.js'
import { readLink, writeLink } from './link.js'
import type { PanelLink } from './link.js'
import { LogDrawer, publishLog } from './log.js'
import type { LogEntry } from './log.js'
import { OjTab } from './oj.js'
import { OverviewTab } from './overview.js'
import { PresetsTab } from './presets.js'
import { PROBLEM_VIEWS, ProblemsTab, viewOf } from './problems.js'
import type { ProblemView } from './problems.js'
import { DraftBanner } from './drafts.js'
import { Proposals } from './proposals.js'
import { RememberBlocked, rememberProblem } from './credential.js'
import { SecretsBanner } from './secrets.js'
import { SendProvider } from './send.js'
import { CodeColors } from './code.js'
import { toMessage } from './shared.js'
import type { RunAction, TabKey } from './shared.js'
import { STYLES } from './styles.js'
import { UpdateTab } from './update.js'
import { UpdatePrompt } from './update-prompt.js'

/** Panel identity shared with the sidebar row key. */
export const WORKBENCH_PANEL_ID = 'algohone'

/** Tab order shown in the page header. */
const TABS: readonly { readonly key: TabKey; readonly label: string; readonly icon: (props: GlyphProps) => ReactElement }[] = [
  { key: 'overview', label: '总览', icon: HomeIcon },
  { key: 'problems', label: '题目', icon: ListIcon },
  { key: 'oj', label: 'OJ', icon: PlugIcon },
  { key: 'contests', label: '比赛', icon: TrophyIcon },
  { key: 'templates', label: '模板', icon: TemplateIcon },
  { key: 'git', label: '版本', icon: BranchIcon },
  { key: 'environments', label: '环境', icon: DashboardIcon },
  { key: 'update', label: '更新', icon: DownloadIcon },
  { key: 'help', label: '帮助', icon: HelpIcon },
]

/** What the button at the end of the navigation does, by how the navigation is shown. */
const FOLD_LABELS = { side: '收起侧边栏', top: '展开侧边栏', hidden: '固定侧边栏', icons: '展开侧边栏' } as const

/** Counts shown as tab badges. */
interface Counts {
  readonly problems: number
  readonly oj: number
  readonly contests: number
  /** Problems with changes that are not saved as a version. */
  readonly git: number
  readonly environments: number
}

/** Pause between two reads of a running publication. */
const PUBLISH_POLL_MS = 1_000

/** Failed reads in a row after which a publication counts as lost, so that the panel does not stay busy forever. */
const PUBLISH_MAX_MISSES = 20

/** Coming back to the panel refreshes it, unless it was refreshed this recently. */
const FOCUS_REFRESH_MS = 3_000

/** Keep the objects of problems that did not change, so that a refresh renders only the rows that did. */
function reuseProblems(before: WorkbenchState | null, after: WorkbenchState): WorkbenchState {
  const known = new Map((before?.problems ?? []).map((problem) => [problem.name, problem]))
  return {
    ...after,
    problems: (after.problems ?? []).map((problem) => {
      const old = known.get(problem.name)
      return old !== undefined && JSON.stringify(old) === JSON.stringify(problem) ? old : problem
    }),
  }
}

/**
 * Render the workbench page with its own crash boundary.
 * @param props.linked - the address of the page belongs to the panel, and can name what to open.
 */
export function WorkbenchPanel({ linked = false }: { readonly linked?: boolean }): ReactElement {
  return (
    <PanelErrorBoundary>
      <Workbench linked={linked} />
    </PanelErrorBoundary>
  )
}

/** One contained crash of the panel body: show it in place, keep the GUI alive. */
class PanelErrorBoundary extends Component<{ readonly children: ReactNode }, { readonly error: string | null }> {
  state: { readonly error: string | null } = { error: null }

  static getDerivedStateFromError(error: unknown): { readonly error: string } {
    return { error: toMessage(error) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[algohone] 面板渲染失败', error, info.componentStack)
  }

  private readonly reset = (): void => {
    this.setState({ error: null })
  }

  render(): ReactNode {
    if (this.state.error !== null) {
      return (
        <section className="aho" data-aho-view="">
          <style>{STYLES}</style>
          <div className="aho-fatal">
            <h2>面板渲染出错</h2>
            <p className="aho-fatal-msg">{this.state.error}</p>
            <button type="button" className="aho-btn primary" onClick={this.reset}>重试渲染</button>
          </div>
        </section>
      )
    }
    return this.props.children
  }
}

/** The workbench page state machine. */
function Workbench({ linked }: { readonly linked: boolean }): ReactElement {
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const [state, setSnapshot] = useState<WorkbenchState | null>(null)
  /** Counts state reads and changes, so that an answer that was overtaken by a newer one is dropped. */
  const revision = useRef(0)
  const setState = useCallback((next: WorkbenchState): void => {
    revision.current += 1
    setSnapshot((before) => reuseProblems(before, next))
  }, [])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [link] = useState<PanelLink | undefined>(() => (linked ? readLink(window.location.hash) : undefined))
  const [bare, setBare] = useState(link?.bare ?? false)
  /** What the address names, until something else is opened. */
  const named = useRef(link)
  /** Counts the addresses opened, so that a page left half-way starts afresh. */
  const [visit, setVisit] = useState(0)
  const [tab, setTab] = useState<TabKey>(link?.tab ?? 'overview')
  const [own, setBusy] = useState<string | null>(null)
  const [log, setLog] = useState<LogEntry | null>(null)
  /** Ticked problems; kept while other pages are open. */
  const ticks = useTicks()
  const [problemName, setProblemName] = useState<string | null>(link?.problem ?? null)
  // `null` opens the tools of the next step.
  const [problemView, setProblemView] = useState<ProblemView | null>(link?.view ?? null)
  const [creating, setCreating] = useState(link?.create ?? false)
  const [contestId, setContestId] = useState<string | null>(link?.contest ?? null)
  /** Page that asked for a new OJ connection. */
  const [connecting, setConnecting] = useState<TabKey | null>(null)
  const refreshedAt = useRef(0)
  const [guiding, setGuiding] = useState(false)
  const [updating, setUpdating] = useState(false)
  // Opens by itself once, on a computer that has not used the workbench.
  // Not over a page that was asked for.
  const welcomed = useRef(link !== undefined || EMBEDDER !== undefined)
  const guideStatus = state?.guide.status
  useEffect(() => {
    if (guideStatus !== 'new' || welcomed.current) return
    welcomed.current = true
    setGuiding(true)
  }, [guideStatus])
  useEffect(() => {
    if (!linked) return undefined
    const open = (): void => {
      const next = readLink(window.location.hash)
      named.current = next
      setBare(next?.bare ?? false)
      if (next === undefined) return
      welcomed.current = true
      setVisit((count) => count + 1)
      setConnecting(null)
      setTab(next.tab)
      setProblemName(next.problem ?? null)
      setProblemView(next.view ?? null)
      setCreating(next.create)
      setContestId(next.contest ?? null)
    }
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [linked])
  // Drop the address once something else is open. Going to the same address again then opens it again.
  useEffect(() => {
    const at = named.current
    if (at === undefined || at.tab === tab && (at.problem ?? null) === problemName && (at.view ?? null) === problemView
      && at.create === creating && (at.contest ?? null) === contestId) return
    named.current = undefined
    window.history.replaceState(null, '', `${window.location.pathname}${at.bare ? '#bare' : ''}`)
  }, [tab, problemName, problemView, creating, contestId, visit])

  const refresh = useCallback(async (): Promise<void> => {
    refreshedAt.current = Date.now()
    revision.current += 1
    const own = revision.current
    setLoading(true)
    try {
      const result = await fetchState()
      if (!alive.current || own !== revision.current) return
      if (result.ok) {
        setState(result.value)
        setLoadError(null)
      } else {
        setLoadError(result.error)
      }
    } catch (error) {
      if (alive.current && own === revision.current) setLoadError(toMessage(error))
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [setState])

  const batch = useBatch(() => void refresh())
  const followBatch = batch.follow
  const busy = own ?? (isActive(batch.job) ? 'batch' : null)

  /** Follow a publication to its end; the host keeps running it even when the panel closes. */
  const follow = useCallback(async (first: PublishJob): Promise<boolean> => {
    let job = first
    let misses = 0
    setBusy('publish')
    while (alive.current) {
      setLog(publishLog(job))
      if (job.status !== 'running') break
      await new Promise((resolve) => setTimeout(resolve, PUBLISH_POLL_MS))
      const result = await fetchPublishJob()
      // One failed read says nothing about the publication itself, so keep polling for a while.
      misses = result.ok ? 0 : misses + 1
      if (result.ok && result.value !== null) job = result.value
      else if (result.ok) job = { ...job, status: 'failed', message: '服务已重启，发布结果未知，请到 OJ 核对' }
      else if (misses >= PUBLISH_MAX_MISSES) job = { ...job, status: 'failed', message: `一直连接不上服务，发布结果未知，请到 OJ 核对（${result.error}）` }
    }
    if (!alive.current) return false
    setBusy(null)
    // Where a problem is published is part of the state.
    void refresh()
    return job.status === 'ok'
  }, [refresh])

  useEffect(() => {
    void refresh()
    void fetchPublishJob().then((result) => {
      if (alive.current && result.ok && result.value?.status === 'running') void follow(result.value)
    })
  }, [refresh, follow])

  const run = useCallback<RunAction>(async (key, title, action, onOutcome) => {
    const problem = 'dir' in action && action.dir !== undefined ? { problem: action.dir } : {}
    // The preview shows a changed statement at once, and scrolling to a log would hide the checkboxes.
    const quiet = ['statement-save', 'batch-stop', 'batch-view', 'knowledge-view', 'batch-jobs'].includes(action.kind) || /^(proposal|secrets)-/.test(action.kind)
    setBusy(key)
    setLog(quiet || action.kind.startsWith('batch-') ? null : { title, tone: 'running', ...problem })
    try {
      const result = await runAction(action)
      if (!alive.current) return false
      if (!result.ok) {
        setLog({ title, tone: 'error', message: result.error, ...problem })
        return false
      }
      const outcome = result.value
      onOutcome?.(outcome)
      if (outcome.batch !== undefined) {
        followBatch(outcome.batch)
        return true
      }
      if (outcome.job !== undefined) return await follow(outcome.job)
      if (outcome.picked !== undefined || outcome.edits !== undefined && outcome.state === undefined || outcome.ok && (outcome.preview !== undefined || outcome.contests !== undefined || outcome.comparison !== undefined || outcome.push !== undefined)) {
        // The form shows the answer itself, and an open log would cover its confirmations.
        setLog(null)
        if (outcome.comparison !== undefined) void refresh()
        return outcome.ok
      }
      // A passed verification has a report of its own, which the raw output would push off the screen.
      setLog((quiet || action.kind === 'verify') && outcome.ok ? null : {
        title,
        tone: outcome.ok ? 'ok' : 'error',
        message: outcome.message,
        command: outcome.command,
        ...problem,
        ...promptOf({ kind: action.kind, title, ok: outcome.ok, message: outcome.message, command: outcome.command, ...problem }),
      })
      if (outcome.state !== undefined) {
        setState(outcome.state)
        setLoadError(null)
      } else if (['build', 'verify', 'generate'].includes(action.kind)) {
        // These move a problem forward, and their outcomes carry no state.
        void refresh()
      }
      return outcome.ok
    } catch (error) {
      if (alive.current) setLog({ title, tone: 'error', message: toMessage(error), ...problem })
      return false
    } finally {
      if (alive.current) setBusy(null)
    }
  }, [follow, followBatch, refresh, setState])

  // Agents and editors change the files while the panel is in the background.
  useEffect(() => {
    if (busy !== null) return undefined
    const catchUp = (): void => {
      if (document.visibilityState === 'visible' && Date.now() - refreshedAt.current > FOCUS_REFRESH_MS) void refresh()
    }
    window.addEventListener('focus', catchUp)
    document.addEventListener('visibilitychange', catchUp)
    return () => {
      window.removeEventListener('focus', catchUp)
      document.removeEventListener('visibilitychange', catchUp)
    }
  }, [busy, refresh])

  /** Upload a problem package and open what it contained. */
  const importFile = useCallback(async (file: File): Promise<void> => {
    const title = `导入 ${file.name}`
    setBusy('import')
    setLog({ title, tone: 'running' })
    const result = await importPackage(file)
    if (!alive.current) return
    setBusy(null)
    if (!result.ok) {
      setLog({ title, tone: 'error', message: result.error })
      return
    }
    const { ok, message, command, imported = [], state: next } = result.value
    if (next !== undefined) setState(next)
    if (imported[0] !== undefined) setProblemName(imported[0])
    setLog({ title, tone: ok ? 'ok' : 'error', message, command, ...promptOf({ kind: 'import', title, ok, message, command, imported }) })
  }, [])

  const git = useGit(state, busy !== null)
  // Shown at once; the state follows when the command is done.
  const [pickedTheme, setPickedTheme] = useState<CodeTheme | null>(null)
  const codeTheme = pickedTheme ?? state?.codeTheme ?? 'blue'
  const colors = useMemo(() => ({
    theme: codeTheme,
    disabled: busy !== null,
    choose: (theme: CodeTheme): void => {
      setPickedTheme(theme)
      void run('code-theme', '更换代码配色', { kind: 'code-theme', theme }).then((ok) => { if (!ok) setPickedTheme(null) })
    },
  }), [codeTheme, busy, run])

  // Inside another program, which usually has a sidebar of its own, the panel folds its sidebar by itself.
  const inside = !linked || EMBEDDER !== undefined
  // Shown at once, like the colors. Saved apart from `run`, so that it also works while a command is running.
  const [movedSidebar, setMovedSidebar] = useState<Partial<SidebarSettings>>({})
  const sidebar: SidebarSettings = { fold: 'top', folded: false, foldedInside: true, ...state?.sidebar, ...movedSidebar }
  const layout = !(inside ? sidebar.foldedInside : sidebar.folded) ? 'side' : sidebar.fold
  const changeSidebar = (change: Partial<SidebarSettings>): void => {
    setMovedSidebar((before) => ({ ...before, ...change }))
    setPeeking(false)
    void runAction({ kind: 'sidebar-view', sidebar: change }).then((result) => {
      if (!alive.current || result.ok && result.value.ok) return
      setMovedSidebar({})
      setLog({ title: '保存侧边栏的样子', tone: 'error', message: result.ok ? result.value.message : result.error })
    })
  }
  const foldSidebar = (folded: boolean): void => changeSidebar(inside ? { foldedInside: folded } : { folded })
  /** The hidden sidebar is open over the page. */
  const [peeking, setPeeking] = useState(false)
  const peekButton = useRef<HTMLButtonElement>(null)
  const head = useRef<HTMLElement>(null)
  useEffect(() => { if (peeking) head.current?.querySelector<HTMLElement>('.aho-tab.is-active')?.focus() }, [peeking])
  const closePeek = (): void => {
    setPeeking(false)
    peekButton.current?.focus()
  }

  const counts = useMemo<Counts>(() => ({
    problems: state?.problems?.length ?? 0,
    oj: state?.oj?.profiles?.length ?? 0,
    contests: state?.contests?.length ?? 0,
    git: git?.problems.filter((entry) => entry.changed > 0).length ?? 0,
    environments: new Set((state?.environments ?? []).filter(isConnected).map((entry) => entry.agent)).size,
  }), [state, git])

  const problems = state?.problems ?? []
  const problem = problems.find((entry) => entry.name === problemName) ?? problems[0]
  // The page around the panel keeps its own address and title in step.
  const here = tab === 'problems' ? { problem: problemName ?? undefined, view: problemView ?? undefined, create: creating } : { create: false }
  const contest = tab === 'contests' && contestId !== null ? contestId : undefined
  const place = writeLink({ tab, ...here, contest })
  const placeTitle = here.create ? '新建题目'
    : here.problem !== undefined ? [problems.find((entry) => entry.name === here.problem)?.badges.title || here.problem, PROBLEM_VIEWS.find((entry) => entry.key === here.view)?.label].filter((text) => text !== undefined).join(' · ')
      : state?.contests.find((entry) => entry.id === contest)?.title ?? contest ?? TABS.find((entry) => entry.key === tab)!.label
  useEffect(() => tellLocation(place, placeTitle), [place, placeTitle])
  const openTab = (next: TabKey): void => {
    setPeeking(false)
    setConnecting(null)
    setCreating(false)
    setContestId(null)
    setTab(next)
  }
  /** Kept the same between renders, so that the rows of a long list are not drawn again. */
  const selectProblem = useCallback((name: string): void => {
    setProblemView(null)
    setCreating(false)
    setProblemName(name)
  }, [])
  const openProblem = (name: string, view: ProblemView | null = null): void => {
    setProblemView(view)
    setProblemName(name)
    openTab('problems')
  }
  /** Open a problem on the tools of its next step, for the buttons that name that step. */
  const openStep = (name: string): void => {
    const entry = problems.find((candidate) => candidate.name === name)
    openProblem(name, entry === undefined ? null : viewOf(entry, state?.oj?.profiles ?? []))
  }
  const create = (): void => {
    openTab('problems')
    setCreating(true)
  }
  /** Remember that the guide was seen; failing to do so only shows it again. */
  const finishGuide = (): void => {
    void runAction({ kind: 'guide-done' }).then((result) => { if (alive.current && result.ok && result.value.state !== undefined) setState(result.value.state) })
  }
  /** Add an OJ connection, then come back to the page that needs it. */
  const connect = (): void => {
    setConnecting(tab)
    setTab('oj')
  }
  // Output of the problem on screen belongs to its detail pane; elsewhere it shrinks to one line at the bottom.
  const inlineLog = tab === 'problems' && problem !== undefined && log?.problem !== undefined
    && (log.problem === problem.path || log.problem === problem.name)
  const logPanel = log === null ? null : (
    <LogDrawer
      key={`${inlineLog ? 'inline' : 'bottom'} ${log.problem ?? ''}`}
      log={log}
      startExpanded={inlineLog || log.problem === undefined}
      disabled={busy !== null}
      onRetry={(action) => void run('publish-retry', log.title, action)}
      onDismiss={() => setLog(null)}
    />
  )

  let body: ReactElement
  if (state === null) {
    body = <StatePlaceholder loading={loading} error={loadError} onRetry={() => void refresh()} />
  } else if (tab === 'problems') {
    body = (
      <ProblemsTab
        state={state}
        git={git}
        busy={busy}
        run={run}
        problem={problem}
        view={problemView}
        onView={setProblemView}
        startOpen={problemName !== null}
        creating={creating}
        onCreating={setCreating}
        onSelect={selectProblem}
        ticks={ticks}
        job={batch.job}
        onDismiss={batch.dismiss}
        onOpen={openProblem}
        onImport={(file) => void importFile(file)}
        onConnect={connect}
        output={inlineLog ? logPanel : null}
      />
    )
  } else if (tab === 'oj') {
    body = <OjTab state={state} busy={busy} run={run} startNew={connecting !== null} onConnected={() => { if (connecting !== null) openTab(connecting) }} />
  } else if (tab === 'contests') {
    body = <ContestsTab key={visit} state={state} busy={busy} run={run} contestId={contestId} onContest={setContestId} onConnect={connect} onOpenProblem={openStep} />
  } else if (tab === 'templates') {
    body = <PresetsTab state={state} busy={busy} run={run} />
  } else if (tab === 'git') {
    body = <GitPage git={git} disabled={busy !== null} run={run} onOpenProblem={(name) => openProblem(name, 'git')} />
  } else if (tab === 'environments') {
    body = <EnvironmentsTab state={state} busy={busy} run={run} />
  } else if (tab === 'update') {
    body = <UpdateTab state={state} busy={busy} run={run} onUpdate={() => setUpdating(true)} />
  } else if (tab === 'help') {
    body = <HelpTab state={state} onGuide={() => setGuiding(true)} sidebar={sidebar} onSidebar={changeSidebar} />
  } else {
    body = (
      <OverviewTab
        state={state}
        busy={busy}
        run={run}
        bare={bare}
        quiet={EMBEDDER !== undefined}
        onNavigate={openTab}
        onOpenProblem={openStep}
        onCreate={create}
        onGuide={() => setGuiding(true)}
        onGuideDone={finishGuide}
      />
    )
  }

  return (
    <section className="aho" data-aho-view="" data-aho-code={colors.theme}>
      <style>{STYLES}</style>
      <RememberBlocked.Provider value={state === null ? null : rememberProblem(state.secrets)}><CodeColors.Provider value={colors}><SendProvider state={state} onFinished={refresh}>
        <div className={`aho-shell is-${layout}${peeking ? ' is-peeking' : ''}`} data-fold={sidebar.fold}>
          {bare || layout !== 'hidden' ? null : (
            <div className="aho-topbar">
              <button ref={peekButton} type="button" className="aho-btn ghost" title="打开侧边栏" aria-label="打开侧边栏" aria-expanded={peeking} onClick={() => setPeeking(true)}><SidebarIcon size={16} /></button>
              <span>{TABS.find((entry) => entry.key === tab)!.label}</span>
              {state?.update?.available ? <button type="button" className="aho-tab-new" onClick={() => openTab('update')}>新版本</button> : null}
            </div>
          )}
          {bare || !peeking ? null : <div className="aho-peek-cover" onClick={closePeek} />}
          {bare ? null : <header ref={head} className="aho-head" onKeyDown={(event) => { if (peeking && event.key === 'Escape') closePeek() }}>
            <h1 className="aho-title">算砚 AlgoHone</h1>
            <nav className="aho-tabs" aria-label="算砚导航">
              {TABS.map((entry) => {
                const badge = state === null ? undefined : tabBadge(entry.key, counts)
                const Icon = entry.icon
                return (
                  <button
                    key={entry.key}
                    type="button"
                    className={entry.key === tab ? 'aho-tab is-active' : 'aho-tab'}
                    title={entry.label}
                    onClick={() => openTab(entry.key)}
                    aria-current={entry.key === tab ? 'page' : undefined}
                  >
                    <Icon size={16} /><span className="aho-tab-label">{entry.label}</span>
                    {badge === undefined ? null : <span className="aho-tab-count">{badge}</span>}
                    {entry.key === 'update' && state?.update?.available ? <span className="aho-tab-new">新</span> : null}
                  </button>
                )
              })}
              <Highlight />
            </nav>
            <button type="button" className={loading ? 'aho-btn ghost aho-refresh is-loading' : 'aho-btn ghost aho-refresh'} title="刷新" aria-label="刷新" onClick={() => void refresh()} disabled={loading}>
              <RefreshIcon size={16} /><span className="aho-tab-label">刷新</span>
            </button>
            <button type="button" className="aho-btn ghost aho-refresh aho-fold" title={FOLD_LABELS[layout]} aria-label={FOLD_LABELS[layout]} onClick={() => foldSidebar(layout === 'side')}>
              <SidebarIcon size={16} /><span className="aho-tab-label">{FOLD_LABELS[layout]}</span>
            </button>
          </header>}
          <div className="aho-main">
            {busy === null ? null : <span className="aho-activity" aria-hidden="true" />}
            <div className="aho-body">
              {loadError !== null ? (
                <div className="aho-banner is-error is-top" role="alert">
                  <span>刷新失败：{loadError}</span>
                  <button type="button" className="aho-btn" onClick={() => void refresh()}>重试</button>
                </div>
              ) : null}
              {state === null || !(state.exposedPasswords > 0) || (tab !== 'overview' && tab !== 'oj') ? null : (
                <div className="aho-banner is-warn is-top" role="alert">
                  <span>早期版本在没有加密的钥匙串里留下了 {state.exposedPasswords} 个 OJ 密码，能读取你文件的程序可以直接看到。算砚已经不用它们，请清除。</span>
                  <button type="button" className="aho-btn" disabled={busy !== null} onClick={() => void run('oj-exposed', '清除未加密的密码', { kind: 'oj-exposed-clear' })}>清除这些密码</button>
                </div>
              )}
              {state === null ? null : <SecretsBanner secrets={state.secrets} disabled={busy !== null} run={run} onManage={tab === 'environments' ? undefined : () => openTab('environments')} />}
              {state === null || tab !== 'problems' || creating || problemName === null || problem?.name === problemName ? null : (
                <div className="aho-banner is-warn is-top" role="alert"><span>没有找到题目 {problemName}{problem === undefined ? '' : '，下面显示的是另一道题'}。</span></div>
              )}
              {state === null || tab !== 'contests' || contestId === null || state.contests.some((entry) => entry.id === contestId) ? null : (
                <div className="aho-banner is-warn is-top" role="alert"><span>没有找到比赛 {contestId}{state.contests.length === 0 ? '' : '，下面显示的是另一场比赛'}。</span></div>
              )}
              <DraftBanner />
              {state === null ? null : <Proposals state={state} disabled={busy !== null} run={run} />}
              {body}
            </div>
            {inlineLog ? null : logPanel}
            {state === null || batch.job === null || tab === 'problems' && state.batchView === 'page' ? null : (
              <BatchJobBar job={batch.job} state={state} disabled={busy !== null} run={run} onDismiss={batch.dismiss} onOpenProblem={openProblem} />
            )}
          </div>
        </div>
        {state === null ? null : <UpdatePrompt update={state.update} host={state.host} busy={busy !== null} open={updating} quiet={EMBEDDER !== undefined} onOpen={() => setUpdating(true)} onClose={() => setUpdating(false)} onState={setState} />}
        {!guiding || state === null ? null : (
          <Guide
            state={state}
            onState={setState}
            onClose={(next) => {
              setGuiding(false)
              if (state.guide.status !== 'done') finishGuide()
              if (next === 'create') create()
              else if (next !== undefined) openTab(next)
            }}
          />
        )}
      </SendProvider></CodeColors.Provider></RememberBlocked.Provider>
    </section>
  )
}

/** The instruction of a log entry, when its result needs work. */
function promptOf(entry: Parameters<typeof outputPrompt>[0]): Pick<LogEntry, 'prompt'> {
  const prompt = outputPrompt(entry)
  return prompt === undefined ? {} : { prompt }
}

/** Tab badge for the data tabs. */
function tabBadge(key: TabKey, counts: Counts): number | undefined {
  if (key === 'problems') return counts.problems
  if (key === 'oj') return counts.oj
  if (key === 'contests') return counts.contests
  if (key === 'git') return counts.git === 0 ? undefined : counts.git
  if (key === 'environments') return counts.environments
  return undefined
}

/** First-load / hard-failure placeholder. */
function StatePlaceholder(props: {
  readonly loading: boolean
  readonly error: string | null
  readonly onRetry: () => void
}): ReactElement {
  if (props.loading) {
    return (
      <div className="aho-stack aho-skeleton" role="status">
        <span className="aho-sr">正在读取工作台状态…</span>
        <span />
        <div><span /><span /></div>
      </div>
    )
  }
  return (
    <div className="aho-placeholder">
      <h2>{props.error === null ? '无法读取工作台状态' : '读取工作台状态失败'}</h2>
      <p>{props.error ?? '服务没有返回状态。请确认它仍在运行，且与面板版本一致。'}</p>
      <button type="button" className="aho-btn primary" onClick={props.onRetry}>重试</button>
    </div>
  )
}
