/**
 * 模型 API 的测试：用模拟的 OpenAI 兼容服务，真实运行检查、评测与写入。没有连接真实的服务。
 *
 * 用法：node --test scripts/test_models.mjs（先执行 npm run build:all）
 */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { lineDiff } from '../lib/api/drafts.js'
import { normalizeBase } from '../lib/api/model-client.js'
import { WorkbenchService } from '../lib/api/service.js'

process.env.AHO_IGNORE_BUSY = '1'
// 不使用这台电脑的钥匙串。
process.env.XDG_DATA_HOME = join(tmpdir(), 'aho-no-keyring')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEMO = join(ROOT, 'skills', 'algohone', 'examples', 'demo')
const PYTHON = process.env.AHO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const KEY = 'sk-test-0123456789abcdef'

const call = (name, input, id = `c_${Math.random().toString(36).slice(2)}`) => ({ id, type: 'function', function: { name, arguments: typeof input === 'string' ? input : JSON.stringify(input) } })

/** 按顺序给出回答的服务。一个回答是消息、`{ status, body, headers }`，或者由请求内容得出它们的函数。 */
async function provider(t, answers = []) {
  const requests = []
  const server = createServer((req, res) => {
    let text = ''
    req.on('data', (chunk) => { text += chunk }).on('end', async () => {
      const body = text === '' ? undefined : JSON.parse(text)
      requests.push({ url: req.url, headers: req.headers, body })
      if (req.url.endsWith('/models')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ data: [{ id: 'models/b' }, { id: 'a' }] }))
      }
      let answer = answers.shift() ?? { role: 'assistant', content: '完成' }
      if (typeof answer === 'function') answer = await answer(body, req)
      if (answer === 'hang') return undefined
      if (answer.status !== undefined) {
        res.writeHead(answer.status, { 'content-type': 'application/json', ...answer.headers })
        return res.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? {}))
      }
      // 拆成很小的段，参数会从中间断开。
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (delta, rest = {}) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, ...rest }] })}\n\n`)
      const pieces = (value) => value.match(/[^]{1,700}/g) ?? []
      const { content, tool_calls: calls = [], finish, ...extra } = answer
      send({ role: 'assistant', content: '' })
      for (const [name, value] of Object.entries(extra)) if (name !== 'role') for (const piece of pieces(value)) send({ [name]: piece })
      for (const piece of pieces(content ?? '')) send({ content: piece })
      calls.forEach(({ function: made, ...head }, index) => {
        send({ tool_calls: [{ index, ...head, function: { name: made.name, arguments: '' } }] })
        for (const piece of pieces(made.arguments)) send({ tool_calls: [{ index, function: { arguments: piece } }] })
      })
      send({}, { finish_reason: finish ?? (calls.length > 0 ? 'tool_calls' : 'stop') })
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } })}\n\n`)
      res.end('data: [DONE]\n\n')
      return undefined
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { requests, answers, base: `http://127.0.0.1:${server.address().port}/v1`, chats: () => requests.filter((entry) => entry.url.endsWith('/chat/completions')) }
}

function workbench(t, names = ['set/apple']) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'aho-model-test-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'ws')
  for (const name of names) cpSync(DEMO, join(root, name), { recursive: true })
  const data = join(home, 'data')
  const service = new WorkbenchService({ rootDir: root, homeDir: data, python: PYTHON })
  return {
    home, root, data, service,
    add: async (base, more = {}) => (await service.act({ kind: 'model-save', profile: { provider: 'deepseek', name: '测试', base, model: 'm1', ...more }, key: KEY })).id,
    send: async (model, text, problems = names) => (await service.act({ kind: 'inbox-send', label: '处理', text, about: problems[0], model, problems })).id,
    done: async (id) => {
      await service.models.idle()
      return service.inboxState().items.find((item) => item.id === id)
    },
  }
}

/** 一个目录中的全部文字，用来确认没有写进密钥。 */
function everything(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => readFileSync(join(entry.parentPath, entry.name), 'latin1')).join('\n')
}

const results = (body) => body.messages.filter((message) => message.role === 'tool').map((message) => message.content)

test('接口：保存、测试、模型列表；密钥不写入磁盘，换了网站后作废', async (t) => {
  const { service, data, add } = workbench(t)
  const api = await provider(t, [{ role: 'assistant', content: null, tool_calls: [call('ping', {})] }, { role: 'assistant', content: '你好' }, { status: 401, body: { error: { message: `Incorrect API key provided: ${KEY}` } } }, { status: 302, headers: { location: 'https://example.com/' } }])
  const id = await add(api.base)
  const entry = async () => (await service.state()).models[0]
  assert.deepEqual([(await entry()).key, (await entry()).checked], ['memory', undefined])
  const tested = await service.act({ kind: 'model-test', id })
  assert.ok(tested.ok, tested.message)
  assert.equal(api.requests[0].headers.authorization, `Bearer ${KEY}`)
  assert.equal((await entry()).checked.ok, true)
  assert.match((await service.act({ kind: 'model-test', id })).message, /没有调用工具/)
  const refused = await service.act({ kind: 'model-test', id })
  assert.match(refused.message, /密钥无效（HTTP 401）/)
  assert.ok(!JSON.stringify(refused).includes(KEY))
  assert.match((await service.act({ kind: 'model-test', id })).message, /地址已经改变/)
  assert.deepEqual((await service.act({ kind: 'model-list', id, base: api.base })).models, ['a', 'b'])
  assert.ok(!everything(data).includes(KEY))
  assert.ok(!JSON.stringify(await service.state()).includes(KEY))

  // 同一个网站换模型时密钥不变，结果作废；换了网站时密钥不带过去。
  const profile = { id, provider: 'deepseek', name: '测试', base: api.base, model: 'm2' }
  await service.act({ kind: 'model-save', profile })
  assert.deepEqual([(await entry()).key, (await entry()).checked], ['memory', undefined])
  const other = await provider(t)
  await service.act({ kind: 'model-list', id, base: other.base })
  assert.equal(other.requests[0].headers.authorization, undefined)
  await service.act({ kind: 'model-save', profile: { ...profile, base: other.base } })
  assert.equal((await entry()).key, 'none')
  await service.act({ kind: 'model-delete', id })
  assert.deepEqual((await service.state()).models, [])
})

test('接口：地址的写法', () => {
  assert.equal(normalizeBase(' https://api.deepseek.com/v1/chat/completions/ '), 'https://api.deepseek.com/v1')
  for (const base of ['http://127.0.0.1:11434/v1', 'http://192.168.1.5/v1', 'http://[::1]:8/v1', 'http://localhost/v1']) assert.equal(normalizeBase(base), base)
  for (const base of ['http://api.example.com/v1', 'ftp://a/b', 'api.deepseek.com', 'https://u:p@a.com', 'https://a.com/?key=1', 'http://127.0.0.1.evil.com/v1']) assert.throws(() => normalizeBase(base), undefined, base)
})

test('改题：只改副本，核对后才写入，检查结果一起带回', async (t) => {
  const { root, data, service, add, send, done } = workbench(t)
  const dir = join(root, 'set/apple')
  const editorial = '# 题解\n\n枚举右端点。\n'
  const api = await provider(t, [
    { role: 'assistant', content: null, reasoning_content: '先看规范', tool_calls: [{ ...call('algohone_guide', {}), extra_content: { google: { thought_signature: 'sig' } } }, call('algohone_preset', {}), call('list_files', { dir })] },
    { role: 'assistant', content: null, tool_calls: [call('read_file', { path: 'std/std.cpp' }), call('write_file', { path: 'solution/solution.md', content: editorial }), call('edit_file', { path: 'spec.json', old: '"title"', new: '"title"' })] },
    { role: 'assistant', content: null, tool_calls: [call('algohone_run', { input: 'sample/1.in', output: 'sample/9.out' }), call('delete_file', { path: 'brute.cpp' }), call('algohone_judge', {})] },
    { role: 'assistant', content: null, tool_calls: [call('delete_file', { path: 'sample/9.out' }), call('write_file', { path: 'brute.cpp', content: readFileSync(join(dir, 'brute.cpp'), 'utf8') }), call('algohone_verify', {})] },
    { role: 'assistant', content: '<think>想想</think>补了题解，验题通过。' },
  ])
  const before = everything(dir)
  const id = await send(await add(api.base), `写题解：${dir}`)
  assert.match(service.inboxState().items[0].status, /running/)
  const item = await done(id)
  assert.deepEqual([item.status, item.agent, item.summary], ['done', '测试', '补了题解，验题通过。'])
  assert.deepEqual(item.run, { step: '', changes: 1, input: 500, output: 50 })
  assert.equal(everything(dir), before)

  const chats = api.chats()
  // 思考内容与签名原样送回。
  const echoed = chats[1].body.messages[2]
  assert.equal(echoed.reasoning_content, '先看规范')
  assert.deepEqual(echoed.tool_calls[0].extra_content, { google: { thought_signature: 'sig' } })
  const [guide, preset, files, std, wrote, edited, ran, , judged, , , verified] = results(chats[4].body)
  assert.match(guide, /# 角色/)
  assert.ok(JSON.parse(preset).editorialTemplate.length > 50)
  assert.match(files, /std\/std\.cpp {2}\d+ 字节/)
  assert.equal(std, readFileSync(join(dir, 'std/std.cpp'), 'utf8'))
  assert.match(wrote, /已写入/)
  assert.match(edited, /已写入/)
  assert.match(ran, /输出已写入 sample\/9\.out/)
  assert.match(judged, /得分 100\/100/)
  assert.match(verified, /^apple：/)

  const draft = await service.draft(id)
  assert.deepEqual(draft.changes.map(({ problem, path, kind, lines, conflict }) => [problem, path, kind, lines, conflict]), [['set/apple', 'solution/solution.md', 'added', { added: 3, removed: 0 }, false]])
  assert.match(draft.changes[0].diff, /^@@ -0,0 \+1,3 @@\n\+# 题解/)
  assert.equal(draft.checks[0].message, '检查通过，验题通过')
  await assert.rejects(service.act({ kind: 'inbox-remove', id }), /还有没有核对的改动/)
  const applied = await service.act({ kind: 'draft-apply', id, files: [{ problem: 'set/apple', path: 'solution/solution.md' }] })
  assert.ok(applied.ok, applied.message)
  assert.equal(readFileSync(join(dir, 'solution/solution.md'), 'utf8'), editorial)
  assert.equal(applied.state.problems[0].verified, 'ok')
  assert.ok(!existsSync(join(data, 'drafts', id, 'work')))
  await assert.rejects(service.draft(id), /没有等待核对的改动/)
  const { usage } = applied.state.models[0]
  assert.deepEqual(usage, { runs: 1, input: 500, output: 50 })
  await service.act({ kind: 'inbox-remove', id })
  assert.ok(!existsSync(join(data, 'drafts', id)))
})

test('写入：你改过的文件不覆盖，没有选的留下，也可以全部不要', async (t) => {
  const { root, service, add, send, done } = workbench(t)
  const dir = join(root, 'set/apple')
  const edits = [call('write_file', { path: 'problem.md', content: '模型的题面\n' }), call('write_file', { path: 'extra/a.txt', content: 'a\n' }), call('write_file', { path: 'extra/b.txt', content: 'b\n' }), call('delete_file', { path: 'wrong_int.cpp' })]
  const api = await provider(t, [{ role: 'assistant', content: null, tool_calls: edits }])
  const model = await add(api.base)
  const id = await send(model, '改')
  assert.equal((await done(id)).run.changes, 4)
  writeFileSync(join(dir, 'problem.md'), '我自己改的\n')
  const { changes } = await service.draft(id)
  assert.deepEqual(changes.map(({ path, kind, conflict }) => [path, kind, conflict]), [['problem.md', 'changed', true], ['extra/a.txt', 'added', false], ['extra/b.txt', 'added', false], ['wrong_int.cpp', 'deleted', false]])
  const pick = (...paths) => service.act({ kind: 'draft-apply', id, files: paths.map((path) => ({ problem: 'set/apple', path })) })
  const first = await pick('problem.md', 'extra/a.txt', 'wrong_int.cpp')
  assert.equal(first.ok, false)
  assert.match(first.message, /写入了 2 个文件，1 个没有写入。problem\.md：模型开始以后你改过它/)
  assert.equal(readFileSync(join(dir, 'problem.md'), 'utf8'), '我自己改的\n')
  assert.ok(existsSync(join(dir, 'extra/a.txt')) && !existsSync(join(dir, 'extra/b.txt')) && !existsSync(join(dir, 'wrong_int.cpp')))
  // 目录换成了指向外面的链接时不写。
  const outside = mkdtempSync(join(tmpdir(), 'aho-outside-'))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  rmSync(join(dir, 'extra'), { recursive: true })
  symlinkSync(outside, join(dir, 'extra'), 'junction')
  assert.match((await pick('extra/b.txt')).message, /指向题目之外/)
  assert.deepEqual(readdirSync(outside), [])
  assert.ok((await service.act({ kind: 'draft-dismiss', id })).ok)
  assert.equal(service.inboxState().items[0].run.changes, 0)
})

test('限制：不能离开题目、读别的题、执行命令或看到环境变量中的密钥', async (t) => {
  const { root, service, add, send, done } = workbench(t, ['apple', 'pear'])
  process.env.HYDRO_PASSWORD = 'top-secret-value'
  t.after(() => { delete process.env.HYDRO_PASSWORD })
  const spy = '#include <bits/stdc++.h>\nint main(){const char*p=getenv("HYDRO_PASSWORD");puts(p?p:"none");int r=symlink("/etc","LINK/etc");return r*0;}\n#include <unistd.h>\n'
  const calls = [
    call('read_file', { path: '../pear/problem.md' }), call('read_file', { dir: 'pear', path: 'problem.md' }), call('read_file', { dir: join(root, 'pear'), path: 'problem.md' }), call('read_file', { path: '/etc/passwd' }),
    call('write_file', { path: '.aho/verify.json', content: '{}' }), call('write_file', { path: 'spec.json', content: '{' }), call('algohone_guide', { file: '../../package.json' }),
    call('algohone_script', { name: 'rm' }), call('bash', { command: 'ls' }), call('algohone_judge', { source: '../../../../etc/passwd' }), call('write_file', '{"path": "a.txt", "content": "半'),
  ]
  const api = await provider(t, [{ role: 'assistant', content: null, tool_calls: calls },
    { role: 'assistant', content: null, tool_calls: [call('write_file', { path: 'spy.cpp', content: spy }), call('algohone_run', { input: 'sample/1.in', source: 'spy.cpp' })] }])
  const id = await send(await add(api.base), '试', ['apple'])
  const item = await done(id)
  assert.equal(item.status, 'done', item.summary)
  const answers = results(api.chats().at(-1).body)
  assert.equal(answers.length, 13)
  for (const [index, answer] of answers.slice(0, 11).entries()) assert.match(answer, /没有/, `${index} ${answer}`)
  assert.match(answers[12], /^none$/m)
  // 参数不完整的调用送回时改成空对象，有的服务会拒绝不正确的 JSON。
  assert.equal(api.chats()[1].body.messages[2].tool_calls[10].function.arguments, '{}')
  assert.deepEqual((await service.draft(id)).changes.map((change) => change.path), ['spy.cpp'])
  await assert.rejects(send('nope', '试'), /没有这个模型 API/)
  await assert.rejects(service.act({ kind: 'inbox-send', label: 'x', text: 'x', model: (await service.state()).models[0].id }), /不针对具体的题目/)
})

test('对话：重试、不支持的参数、没有说明就结束、停止', async (t) => {
  const { root, service, add, send, done } = workbench(t)
  const api = await provider(t, [
    { status: 400, body: { error: { message: 'Unknown parameter: stream_options' } } },
    { status: 400, body: [{ error: { message: 'Function tools require reasoning_effort none' } }] },
    { status: 429, headers: { 'retry-after': '0.01' }, body: { error: { message: 'slow down' } } },
    { role: 'assistant', content: '' },
    { role: 'assistant', content: '做好了' },
  ])
  const model = await add(api.base)
  const item = await done(await send(model, '试'))
  assert.deepEqual([item.status, item.summary, item.run.changes], ['done', '做好了', 0])
  const last = api.chats().at(-1).body
  assert.deepEqual([last.stream_options, last.reasoning_effort, last.messages.at(-1).role], [undefined, 'none', 'user'])

  api.answers.push({ status: 402, body: { error: { message: 'Insufficient Balance' } } })
  const broke = await done(await send(model, '试'))
  assert.deepEqual([broke.status, broke.summary], ['failed', '余额不足（HTTP 402）：Insufficient Balance'])

  api.answers.push({ role: 'assistant', content: null, tool_calls: [call('write_file', { path: 'a.txt', content: 'a' })] }, 'hang')
  const id = await send(model, '试')
  while (api.chats().length < 8) await new Promise((next) => setTimeout(next, 20))
  await assert.rejects(service.act({ kind: 'inbox-remove', id }), /请先停止/)
  await assert.rejects(service.draft(id), /还在处理/)
  await service.act({ kind: 'model-stop', id })
  const stopped = await done(id)
  assert.deepEqual([stopped.status, stopped.summary, stopped.run.changes], ['failed', '已停止', 1])

  // 面板中途退出：记为没有完成，改好的部分仍可核对。
  const file = join(service.homeDir, 'drafts', id, 'run.json')
  rmSync(join(service.homeDir, 'inbox', `${id}.done.json`))
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), pid: 2 ** 22 + 1 }))
  const again = new WorkbenchService({ rootDir: root, homeDir: service.homeDir, python: PYTHON })
  const lost = (await again.state()).inbox.items.find((entry) => entry.id === id)
  assert.equal(lost.status, 'failed')
  assert.match(lost.summary, /面板关闭时/)
  assert.equal((await again.draft(id)).changes.length, 1)
})

test('建议：难度与知识点仍由使用者确认', async (t) => {
  const { root, service, add, send, done } = workbench(t, ['apple', 'pear'])
  const api = await provider(t, [{ role: 'assistant', content: null, tool_calls: [call('algohone_propose', { kind: 'problem-facts', items: [{ dir: join(root, 'pear'), difficulty: 7, reason: '需要两步转化' }] })] }])
  const item = await done(await send(await add(api.base), '判断难度'))
  assert.equal(item.status, 'done')
  const [proposal] = (await service.state()).proposals
  assert.deepEqual([proposal.agent, proposal.items.length, proposal.items[0].title], ['测试', 1, 'pear'])
})

test('逐行差异：行号与上下文', () => {
  const lines = Array.from({ length: 30 }, (_, index) => `l${index + 1}`)
  const after = lines.with(4, 'x').toSpliced(20, 1)
  const diff = lineDiff(`${lines.join('\n')}\n`, `${after.join('\n')}\n`)
  assert.deepEqual([diff.added, diff.removed], [1, 2])
  assert.deepEqual(diff.text.split('\n').filter((line) => line.startsWith('@@')), ['@@ -2,7 +2,7 @@', '@@ -18,7 +18,6 @@'])
  assert.deepEqual(lineDiff('a\nb\n', ''), { text: '@@ -1,2 +0,0 @@\n-a\n-b', added: 0, removed: 2 })
})
