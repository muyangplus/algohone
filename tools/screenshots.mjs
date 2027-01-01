/**
 * 截取 docs/images/ 中的面板截图。发布步骤见 docs/dev/release.md，截图要求见 docs/images/README.md。
 *
 * 用法（先执行 npm run build:all）：
 *   node tools/screenshots.mjs [--out <目录>] [--only problems,batch] [--root <目录>]
 *       建立示例题库，启动面板，把每个画面截成电脑与手机、浅色与深色四张。默认输出到 dist/screenshots。
 *   node tools/screenshots.mjs --apply [--out <目录>]
 *       逐张检查后运行：有变化的图片放入 docs/images/，并更新其中的版本和文档图注的版本。
 *   node tools/screenshots.mjs --list
 *       列出图标与每张截图的公开地址和说明，合并到 dev 后可以访问。
 *
 * 题目全部来自仓库，比赛与 OJ 连接是虚构的，OJ 由脚本在本机应答，不联网。
 * 总览页会显示题库的路径，所以默认建在 /srv/problems；目录已经存在、又不是这个脚本建立的，不会改动它。
 * 需要 Playwright 与 Chromium，没有列入开发依赖，要自己安装。
 */
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SKILL = join(REPO, 'skills/algohone')
const IMAGES = join(REPO, 'docs/images')
const PUBLIC = 'https://raw.githubusercontent.com/muyangplus/algohone/dev/docs/images'
const MARK = '.algohone-screenshots'
const PYTHON = process.env.AHO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const VERSION = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).version

const { values: options } = parseArgs({ options: {
  out: { type: 'string', default: join(REPO, 'dist/screenshots') }, root: { type: 'string', default: '/srv/problems' },
  only: { type: 'string' }, apply: { type: 'boolean' }, list: { type: 'boolean' },
} })
const OUT = resolve(options.out)

// ── 示例数据 ──────────────────────────────────────────────────────────────

const FOLDER = '练习'
const CONTESTS = [
  ['暑期训练赛 1', ['max-number', 'xor-zero', 'team-assign', 'bracket-count']],
  ['暑期训练赛 2', ['spiral-seat', 'fruit', 'relay-mst', 'inversion-count']],
  ['暑期训练赛 3', ['triangle-count', 'max-number', 'bracket-count', 'relay-mst']],
  ['暑期训练赛 4', ['fruit', 'xor-zero', 'inversion-count', 'team-assign']],
]

/** 让示例题 fruit 有一份错误解法得满分：只有一箱的测试点换成两箱，这份解法就没有测试点能卡住。 */
function addOverscored(dir) {
  const std = readFileSync(join(dir, 'std/std.cpp'), 'utf8').replace(/^\/\/.*\n/, '')
  const wrong = std.replace('    long long ans = 0;\n', "    if (n == 1) { cout << pq.top() << '\\n'; return 0; }\n$&")
  if (wrong === std) throw new Error('示例题的标程已经改动，需要调整 addOverscored')
  writeFileSync(join(dir, 'wrong_single.cpp'), `// wrong_single.cpp —— 只有一箱时也算了一次合并\n${wrong}`)
  writeFileSync(join(dir, 'data/1.in'), '2\n3 5\n')
  writeFileSync(join(dir, 'data/1.out'), '8\n')
  const file = join(dir, 'spec.json')
  const spec = JSON.parse(readFileSync(file, 'utf8'))
  spec.solutions.push({ source: 'wrong_single.cpp', kind: 'detail', expect: 'WA' })
  writeFileSync(file, `${JSON.stringify(spec, null, 2)}\n`)
}

async function prepare(root, home) {
  if (existsSync(root) && readdirSync(root).length > 0 && !existsSync(join(root, MARK))) throw new Error(`${root} 已经存在，请用 --root 另选目录`)
  rmSync(root, { recursive: true, force: true })
  const place = join(root, FOLDER)
  mkdirSync(place, { recursive: true })
  writeFileSync(join(root, MARK), '')
  for (const level of ['entry', 'intermediate']) cpSync(join(SKILL, 'reference', level), place, { recursive: true, filter: (path) => basename(path) !== '.aho' })
  cpSync(join(SKILL, 'examples/demo'), join(place, 'fruit'), { recursive: true, filter: (path) => basename(path) !== '.aho' })
  addOverscored(join(place, 'fruit'))
  for (const name of ['inversion-count', 'spiral-seat', 'triangle-count', 'fruit']) {
    const { status, stdout, stderr } = spawnSync(PYTHON, [join(SKILL, 'generator/verify_solutions.py'), join(place, name)], { encoding: 'utf8', env: { ...process.env, AHO_HOME: home } })
    if (status !== (name === 'fruit' ? 1 : 0)) throw new Error(`${name} 的验题结果与预期不符：\n${stdout}${stderr}`)
    console.log(`[verify] ${name}`)
  }
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'guide.json'), '{ "done": true }\n')
  const [{ WorkbenchService }, { ProcessCredentials }] = await Promise.all(['service', 'credentials'].map((name) => import(`../lib/api/${name}.js`)))
  const service = new WorkbenchService({ rootDir: root, homeDir: home, python: PYTHON, host: 'standalone', credentials: new ProcessCredentials({}) })
  const act = async (action) => { const { ok, message } = await service.act(action); if (!ok) throw new Error(message) }
  for (const [index, [title, names]] of CONTESTS.entries()) await act({ kind: 'contest-save', contest: { id: `w${index + 1}`, title, problems: names.map((name) => `${FOLDER}/${name}`) } })
  await act({ kind: 'oj-save', profile: { id: 'demo', kind: 'hydro', name: '示例 OJ', base: 'http://hydro.example.com', user: 'teacher', credentialEnv: 'HYDRO_PASSWORD' } })
}

// 模型 API 的画面：模拟的模型给 spiral-seat 补写题解，检查与验题是真实运行的。
const EDITORIAL = `# 螺旋座位 题解

## 思路

编号是一圈一圈排的。设当前一圈有 $h$ 行 $w$ 列，$h, w \\ge 2$ 时它有 $2(h + w) - 4$ 个座位。
$k$ 超过这个数就减去它，进入里面一圈；否则答案就在这一圈的某一条边上，直接算出行号和列号。

## 细节

只剩一行或一列时没有完整的一圈，要单独处理。

## 复杂度

最多经过 $\\min(n, m) / 2$ 圈，时间 $O(\\min(n, m))$，空间 $O(1)$。
`
const MODEL_STEPS = [
  [['read_file', { path: 'problem.md' }], ['read_file', { path: 'std/std.cpp' }]],
  [['write_file', { path: 'solution/solution.md', content: EDITORIAL }]],
]

async function addModelDraft(root, home, base) {
  const { WorkbenchService } = await import('../lib/api/service.js')
  const service = new WorkbenchService({ rootDir: root, homeDir: home, python: PYTHON })
  const act = async (action) => { const result = await service.act(action); if (!result.ok) throw new Error(result.message); return result }
  const { id: model } = await act({ kind: 'model-save', profile: { provider: 'custom', name: '示例模型', base, model: 'example-model' } })
  const problem = `${FOLDER}/spiral-seat`
  await act({ kind: 'inbox-send', label: '写题解', text: '按题解规范写出这道题的题解。', about: problem, model, problems: [problem] })
  await service.models.idle()
  const run = service.inboxState().items[0]?.run
  if (run?.changes !== 1) throw new Error(`模拟的模型没有改好：${JSON.stringify(run)}`)
}

/** 代替兼容 OpenAI 接口的模型应答：依次给出 MODEL_STEPS 中的工具调用，最后说明做了什么。 */
function answerModel(text, response) {
  const step = MODEL_STEPS[JSON.parse(text).messages.filter((message) => message.role === 'assistant').length]
  const delta = step === undefined ? { content: '已写好题解。' } : { tool_calls: step.map(([name, input], index) => ({ index, id: `call_${index}`, type: 'function', function: { name, arguments: JSON.stringify(input) } })) }
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const part of [
    { choices: [{ index: 0, delta: { role: 'assistant', ...delta } }] },
    { choices: [{ index: 0, delta: {}, finish_reason: step === undefined ? 'stop' : 'tool_calls' }] },
    { choices: [], usage: { prompt_tokens: 6200, completion_tokens: 480 } },
  ]) response.write(`data: ${JSON.stringify(part)}\n\n`)
  response.end('data: [DONE]\n\n')
}

/** 代替 Hydro 与模型应答。面板经 HTTP_PROXY 访问 hydro.example.com，请求都到这里。 */
const fakeHydro = createServer((request, response) => {
  let text = ''
  request.on('data', (chunk) => { text += chunk }).on('end', () => {
    const path = request.url.replace(/^https?:\/\/[^/]+/, '')
    if (path.endsWith('/chat/completions')) return answerModel(text, response)
    const say = (body, headers = {}) => { response.writeHead(200, { 'content-type': 'application/json', ...headers }); response.end(JSON.stringify(body)) }
    if (/\/login/.test(path)) return say({ url: '/' }, { 'set-cookie': ['sid=abc; path=/', 'sid.sig=def; path=/'] })
    if (/\/p\?page=/.test(path)) return say({ page: 1, ppcount: 1, pdocs: Array.from({ length: 12 }, (_, index) => ({ docId: index + 1, title: '示例', pid: `P${1001 + index}` })) })
    if (/\/status/.test(path)) return say({ stats: [], languages: {} })
    return say(/problem\/import/.test(path) ? {} : { ddocs: [] })
  })
})

// ── 画面 ──────────────────────────────────────────────────────────────────

const tab = async (page, name) => { await page.click(`.aho-tab[title="${name}"]`); await page.waitForTimeout(500) }
const openProblem = async (page, name) => { await tab(page, '题目'); await page.getByText(name, { exact: true }).first().click(); await page.waitForTimeout(900) }
const openStep = (page, name) => page.locator('.aho-views.is-steps button').filter({ hasText: name }).first().click()
const blur = (page) => page.evaluate(() => document.activeElement.blur())
const toTop = (page) => page.evaluate(() => document.querySelectorAll('*').forEach((element) => { if (element.scrollTop) element.scrollTop = 0 }))
const scrollTo = (page, text) => page.evaluate((wanted) => {
  const element = [...document.querySelectorAll('h1,h2,h3,h4,strong,span,div,p')].filter((one) => one.textContent.trim() === wanted).pop()
  if (!element) throw new Error(`没有找到「${wanted}」`)
  element.style.scrollMarginTop = '12px'
  element.scrollIntoView({ block: 'start' })
}, text)
const pickTopics = async (page, box, names) => {
  for (const name of names) { await box.fill(name); await page.waitForTimeout(250); await box.press('Enter') }
  await box.press('Escape')
}

const SCREENS = {
  overview: async (page) => {
    await tab(page, '总览')
    const dismiss = page.getByText('不再提示')
    if (await dismiss.count() > 0) await dismiss.first().click()
  },
  problems: (page, phone) => phone ? tab(page, '题目') : openProblem(page, 'inversion-count'),
  'new-problem': async (page) => {
    await tab(page, '题目')
    await page.getByText('新建题目', { exact: true }).first().click()
    await page.getByPlaceholder('例如 末班地铁').fill('末班地铁')
    await page.getByPlaceholder(/例如 last-metro/).fill(`${FOLDER}/last-metro`)
    await page.locator('select').filter({ hasText: '以后再定' }).selectOption({ label: '5，入门级' })
    await pickTopics(page, page.getByRole('combobox', { name: '知识点' }), ['最短路'])
    await page.getByPlaceholder(/题意、期望/).fill('给出每条线路的末班车时间，求最晚几点出发还能到家。\n期望做法是在时间上反向求最短路，要卡掉正向贪心。')
    await blur(page)
  },
  batch: async (page) => {
    await tab(page, '题目')
    for (const name of ['fruit', 'inversion-count', 'spiral-seat']) await page.locator(`input[type=checkbox][aria-label*="${name}"]`).first().check()
    await blur(page)
    await toTop(page)
  },
  'verify-counterexample': async (page) => {
    await openProblem(page, 'fruit')
    await openStep(page, '验题')
    await page.waitForTimeout(600)
    await scrollTo(page, '一键验题')
  },
  'publish-preview': async (page) => {
    await openProblem(page, 'inversion-count')
    await openStep(page, '发布')
    await page.waitForTimeout(1500)
    await page.getByRole('button', { name: '预演', exact: true }).click()
    await page.getByText('预演通过').first().waitFor()
    await blur(page)
    await toTop(page)
  },
  'contest-pick': async (page) => {
    await tab(page, '比赛')
    await page.getByText('新建比赛', { exact: true }).first().click()
    await page.locator('input[placeholder*="春季训练赛"]').fill('秋季训练赛 1')
    for (let index = 0; index < 2; index++) await page.getByText('添加一组条件').click()
    const groups = page.locator('[role=group][aria-label*="组条件"]')
    for (const [index, [count, low, high, topics]] of [['1', '1', '3', ['堆']], ['2', '3', '5', ['数学', '排序']], ['1', '6', '8', ['最小生成树']]].entries()) {
      const numbers = groups.nth(index).locator('input:not([role=combobox])')
      for (const [position, value] of [count, low, high].entries()) await numbers.nth(position).fill(value)
      await pickTopics(page, groups.nth(index).getByRole('combobox', { name: '知识点' }), topics)
    }
    await page.getByText('允许选其他比赛用过的题').click()
    await page.getByRole('button', { name: /选题$/ }).click()
    await page.waitForTimeout(1200)
    await blur(page)
    await scrollTo(page, '按条件选题')
  },
  // 放在最后：有改动等待核对时，每个标签页上方都会显示提示。
  'model-api': async (page) => {
    await page.getByRole('button', { name: '核对改动' }).first().click()
    await page.locator('dialog[open] .aho-draft').first().waitFor()
    await blur(page)
  },
}

const launch = () => createRequire(import.meta.url)('playwright').chromium.launch()

async function capture(names) {
  const work = mkdtempSync(join(tmpdir(), 'aho-screenshots-'))
  let panel, browser
  try {
    const home = join(work, 'home')
    await prepare(resolve(options.root), home)
    await new Promise((done) => fakeHydro.listen(0, '127.0.0.1', done))
    const proxy = `http://127.0.0.1:${fakeHydro.address().port}`
    panel = spawn(process.execPath, [join(REPO, 'lib/cli.js'), 'panel', '--no-open', '--port', '0', '--root', resolve(options.root)], {
      env: { ...process.env, AHO_HOME: home, AHO_NO_UPDATE: '1', TZ: 'Asia/Shanghai', HYDRO_PASSWORD: 'demo', HTTP_PROXY: proxy, http_proxy: proxy, NO_PROXY: '', no_proxy: '' },
    })
    const url = await new Promise((done, fail) => {
      let text = ''
      const read = (chunk) => { text += chunk; const found = /http\S+/.exec(text); if (found) done(found[0]) }
      panel.stdout.on('data', read)
      panel.stderr.on('data', read)
      panel.once('exit', () => fail(new Error(`面板没有启动：${text}`)))
    })
    browser = await launch()
    mkdirSync(OUT, { recursive: true })
    for (const name of names) {
      if (name === 'model-api') await addModelDraft(resolve(options.root), home, `${proxy}/v1`)
      for (const phone of [false, true]) {
        const context = await browser.newContext({
          deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light',
          ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } }),
        })
        const page = await context.newPage()
        page.setDefaultTimeout(8000)
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        await page.goto(url)
        await page.waitForSelector('.aho-tab')
        await page.waitForTimeout(400)
        await SCREENS[name](page, phone)
        await page.waitForTimeout(500)
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push('页面超出屏幕宽度')
        if (errors.length > 0) throw new Error(`${name}${phone ? '（手机）' : ''}：${errors.join('；')}`)
        for (const scheme of ['light', 'dark']) {
          await page.emulateMedia({ colorScheme: scheme })
          await page.waitForTimeout(400)
          await page.screenshot({ path: join(OUT, `${phone ? 'phone-' : ''}${name}-${scheme}.png`) })
        }
        await context.close()
      }
      console.log(`[shot] ${name}`)
    }
  } finally {
    await browser?.close()
    panel?.kill()
    fakeHydro.close()
    rmSync(work, { recursive: true, force: true })
  }
  console.log(`[result] 截图在 ${OUT}，请逐张检查，再用 --apply 放入 docs/images/`)
}

// ── 放入文档 ──────────────────────────────────────────────────────────────

/** 表格中的画面：[{ name, text, version }]。 */
const table = () => [...readFileSync(join(IMAGES, 'README.md'), 'utf8').matchAll(/^\| `([\w-]+)` \| (.+?) \| (\S+) \|$/gm)].map(([, name, text, version]) => ({ name, text, version }))

/** 两张图的画面是否相同。同一画面重新压缩后文件不同，所以比较像素。 */
async function samePicture(page, one, other) {
  const [a, b] = [one, other].map((file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`)
  return page.evaluate(async (sources) => {
    const [first, second] = await Promise.all(sources.map(async (source) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
      canvas.drawImage(image, 0, 0)
      return canvas.getImageData(0, 0, image.width, image.height)
    }))
    return first.width === second.width && first.height === second.height && first.data.every((value, index) => value === second.data[index])
  }, [a, b])
}

async function apply() {
  const files = existsSync(OUT) ? readdirSync(OUT).filter((name) => name.endsWith('.png')) : []
  const names = [...new Set(files.map((file) => file.replace(/^phone-/, '').replace(/-(light|dark)\.png$/, '')))]
  if (names.length === 0) throw new Error(`${OUT} 中没有截图，请先截取`)
  const known = table()
  for (const name of names) if (!known.some((row) => row.name === name)) throw new Error(`请先在 docs/images/README.md 的表格中登记 ${name}`)
  const browser = await launch()
  try {
    const page = await browser.newPage()
    for (const file of files) {
      const target = join(IMAGES, file)
      if (existsSync(target) && await samePicture(page, join(OUT, file), target)) continue
      copyFileSync(join(OUT, file), target)
      console.log(`[update] ${file}`)
    }
  } finally { await browser.close() }
  const edit = (file, change) => {
    const text = readFileSync(file, 'utf8')
    const changed = change(text)
    if (changed !== text) { writeFileSync(file, changed); console.log(`[version] ${file.slice(REPO.length + 1)}`) }
  }
  edit(join(IMAGES, 'README.md'), (text) => text.replace(/^(\| `([\w-]+)` \| .+ \| )\S+ \|$/gm, (line, head, name) => names.includes(name) ? `${head}${VERSION} |` : line))
  const docs = ['docs', 'docs/en'].flatMap((folder) => readdirSync(join(REPO, folder)).filter((name) => name.endsWith('.md')).map((name) => join(REPO, folder, name)))
  for (const file of [join(REPO, 'README.md'), ...docs]) {
    // 图注是图片后的一行，其中的版本随截图更新。
    edit(file, (text) => text.replace(/images\/([\w-]+)-light\.png[^\n]*\n<\/picture>\n\n[^\n]+/g, (part, name) => names.includes(name) ? part.replace(/\d+\.\d+\.\d+(?![^\n]*\n)/, VERSION) : part))
  }
  console.log('[result] 已更新。图注有变化时，再运行 python tools/docs_en.py 登记英文文档')
}

function list() {
  console.log(`图标：${PUBLIC}/icon.svg\n`)
  for (const { name, text, version } of table()) {
    console.log(`${text}（${version}）`)
    for (const prefix of ['', 'phone-']) for (const scheme of ['light', 'dark']) console.log(`- ${prefix ? '手机' : '电脑'}，${scheme === 'light' ? '浅色' : '深色'}：${PUBLIC}/${prefix}${name}-${scheme}.png`)
    console.log('')
  }
}

const names = options.only?.split(',') ?? Object.keys(SCREENS)
const unknown = names.filter((name) => !Object.hasOwn(SCREENS, name))
if (unknown.length > 0) throw new Error(`没有这个画面：${unknown.join('、')}`)
if (options.list) list()
else if (options.apply) await apply()
else await capture(names)
