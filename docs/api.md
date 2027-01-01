# 对外接口

本文说明其他程序怎样调用算砚：选题、读取题目资料、发布题目、创建比赛，以及把面板嵌入自己的页面。只在算砚中出题时不需要阅读。

## 兼容承诺

- 本文写到的命令、字段、取值、环境变量与地址保持稳定。以后可以增加新的接口、字段与取值，不会改名、删除或改变含义。
- 不得不做不兼容的改动时，回答中的 `api` 加一，并在更新日志中写明。现在是 `1`。
- 调用方应忽略不认识的字段。`message` 与 `output` 只给人看，内容可能随时修改，不要用程序解析。
- 面板自己的 HTTP 接口、`algohone` 其他命令的输出、`spec.json` 以外的题目文件位置没有这个承诺。

## 调用方式

```bash
echo '{"problems": ["apple"]}' | algohone api problems --root <工作台根目录>
```

- 请求是一个 JSON 对象，写入标准输入，编码为 UTF-8，写完后要关闭标准输入。没有参数时可以留空。
- 回答是标准输出中的一行 JSON。每个回答都有 `api`、`ok` 与 `message`，没有成功时还有 `error`。
- 请求中有不认识的字段时会拒绝执行，避免写错名称而没有发现。
- 题目用相对工作台根目录的路径表示，例如 `dp/bags`，与回答中的 `dir` 相同。
- 发布可能需要几分钟，调用方不要设置很短的超时，也不要中途结束进程。

| `error` | 含义 | 退出码 |
|---|---|---|
| `usage` | 请求有误：缺少字段、写错名称，或没有这道题、连接与比赛计划 | 2 |
| `login` | 没有登录，或登录失败 | 1 |
| `blocked` | 预演没有通过，不能执行，原因见 `message` 与各题的说明 | 1 |
| `changed` | 确认码无效，或内容在预演之后有变化。没有执行，回答中是新的预演 | 1 |
| `needs-accept` | 还有事项要在 `accept` 中写明。没有执行，回答中是新的预演 | 1 |
| `failed` | 执行失败，可能已经完成一部分，以各题的 `status` 与 `message` 为准 | 1 |

旧版本没有 `api` 命令，会以退出码 2 结束，标准输出为空。可以先调用 `info` 判断能否使用。

## 先预演再确认

`publish` 与 `create-contest` 会写到 OJ，都分两步：

1. 不写 `confirm` 时只预演。回答中 `stage` 为 `preview`，`confirm` 是确认码；
2. 把预演展示给使用者，得到同意后，用同样的请求加上 `confirm` 再调用一次。执行后 `stage` 为 `done`。

调用方必须让使用者看到预演并亲自确认，不能自动把确认码传回来。

- 确认码一小时内有效，只能用一次。超时或中断后重试不会重复发布，请重新预演，并先到 OJ 上核对。
- 请求、本地题目或线上内容与预演时不同时，不会执行，而是返回新的预演。
- 不能执行或不需要执行时，`confirm` 为 `null`。

## 登录

连接在面板的「OJ」页添加，对外接口不能新建连接。需要登录的接口依次使用：

1. 请求中的 `login`：`{"password": "…"}` 或 `{"token": "…"}`，只用于这一次调用，不会保存。SyncOJ 只接受 `token`；
2. 在面板登录时[记住的密码](panel.md#记住密码)；
3. 连接中填写的[环境变量](reference.md#环境变量)。

只在面板中登录、没有勾选「记住密码」时，登录状态留在面板的进程里，对外接口用不到。
记住了 SyncOJ 管理员密码时，每次调用都会签发一个新的访问令牌，建议改用 `login` 或环境变量提供令牌。

## 按条件选题

选题使用已有的命令，见[按条件选题](contests.md#按条件选题)：

```bash
algohone pick 2:4-6:贪心,堆 1:7- --save "春季训练赛" --json --root <工作台根目录>
```

| 字段 | 内容 |
|---|---|
| `ok`、`message` | 是否选够，以及给人看的说明 |
| `problems` | 选中的题目，按比赛顺序 |
| `groups` | 每组条件的结果：`problems`，还差几道 `missing`，各种原因没有选用的题数 `skipped` |
| `id` | 保存的比赛计划的 id，只在写了 `--save` 并且选够时出现 |

没有选够时退出码为 1，不保存。条件写错时退出码为 2，错误写在标准错误中，标准输出为空。

## `info`

返回算砚的版本 `version`、工作台根目录 `root` 与可用的接口名称 `operations`。

## `problems`

读取题目资料，不改动任何文件。

| 请求 | 作用 |
|---|---|
| `problems` | 只读取这些题目，默认读取全部 |
| `content` | 写 `true` 时附上题面、题解与各份解法的全文，默认 `false` |

回答中的 `problems` 每题一项：

| 字段 | 内容 |
|---|---|
| `dir`、`path` | 相对工作台根目录的路径，绝对路径 |
| `title`、`pid`、`difficulty` | 题名、编号与难度，没有填写时为 `null` |
| `tags`、`topics` | `spec.json` 中写的标签；按别名归到知识点清单后的名称，清单中没有的保持原样 |
| `ready` | 题面、标程与数据是否齐全，齐全的题才能被选中 |
| `verified` | 验题结果：`none` 没有验过，`ok`，`failed`，`stale` 之后有改动，`pending` 待复测 |
| `statement`、`editorial` | 题面与题解的文件，相对题目目录，没有时为 `null` |
| `solutions` | 各份解法，标程在最前，见下表 |
| `publications` | 发布到过哪里：`connection`、`oj`、`base`、`place`、`pid`、`at`，以及之后本地有没有改动 `outdated`。连接已删除或改过地址时 `oj` 为 `null` |
| `contests` | 包含这道题的比赛计划的 id |
| `statementText`、`editorialText` | 全文，只在 `content` 为 `true` 时出现，没有时为 `null` |

| 解法的字段 | 内容 |
|---|---|
| `path`、`language` | 文件，相对题目目录；`cpp`、`c`、`java`、`python` 或 `kotlin` |
| `role` | `std` 标程，`brute` 暴力解法，`wrong` 错误解法 |
| `expect` | 预期的结果，例如 `["WA", "TLE"]` |
| `score` | 预期得分 `[最低, 最高]`，没有填写时不出现 |
| `kind` | 错误解法的类别：`detail`、`idea`、`slow` 或 `close`，没有填写时不出现 |
| `code` | 全文，只在 `content` 为 `true` 时出现 |

发布记录只保存在这台电脑上，用脚本发布的题目要在面板中核对一次才会记下。

## `topics`

读取知识点清单与难度等级。请求可以用 `preset` 指定[模板预设](presets.md#模板预设)的 id，默认是正在使用的。

| 字段 | 内容 |
|---|---|
| `preset` | 预设的 `id` 与 `name` |
| `levels` | 难度等级，从易到难：`name`、`min`、`max` |
| `groups` | 知识点大类：`id`、`name` |
| `topics` | 知识点：`id`、`name`、`aliases`、所属大类的名称 `group`、`difficulty`、新题能否使用 `included`、是否由使用者添加 `custom` |

改名后 `id` 不变。

## `contests`

列出比赛计划：`id`、`title`、`problems` 与 `updatedAt`。

## `connections`

列出 OJ 连接，不含密码与登录状态的内容：

| 字段 | 内容 |
|---|---|
| `id`、`name` | 连接的 id 与名称 |
| `oj` | `hydro`、`hoj`、`syncoj`、`domjudge`、`qduoj` 或 `uoj` |
| `base`、`user` | 地址与用户名 |
| `active` | 是否为默认连接 |
| `signedIn` | 有没有可以直接使用的登录信息，不检查是否过期 |
| `rules` | 可以创建的赛制，为空时不能创建比赛 |
| `places` | 能否用 `places` 列出位置 |

## `places`

列出一个连接中可以发布到的位置：HOJ 的团队、Hydro 的其他域，或 SyncOJ 的场次。请求写 `connection`，可以加 `login`。
每个位置有 `id` 与 `name`，场次还有 `status`。

## `publish`

发布新题目，或更新已经发布的题目。

| 请求 | 作用 |
|---|---|
| `connection` | 连接的 id，必填 |
| `problems` 或 `contest` | 要发布的题目，或一个比赛计划的 id，只能写一个 |
| `place` | 位置的 id。SyncOJ 必填，HOJ 与 Hydro 不写时发布到全站或连接的域 |
| `accept` | 只用于 SyncOJ：`overwrite` 覆盖场次中同名的题目，`running` 改动进行中的场次 |
| `confirm`、`login` | 见上文 |

回答中的 `items` 每题一项：

| 字段 | 内容 |
|---|---|
| `problem` | 题目 |
| `change` | `create` 新建，`update` 更新，`same` 与线上一致，`blocked` 不能发布 |
| `pid` | OJ 上的编号，由 OJ 分配时预演中为 `null` |
| `message` | 说明 |
| `changes`、`warnings` | 更新会改动的地方与提醒，只在预演中出现 |
| `status` | 执行的结果：`ok`、`failed`、`same` 不需要发布、`not-run` 没有执行。只在执行后出现 |

- 新建的题目对选手隐藏。SyncOJ 除外，它的可见性由场次决定。
- 有一道题为 `blocked` 时，整个请求都不能执行。请先处理，或去掉这道题。
- 更新时保留线上多出的测试数据。从来没有在这里发布过、但编号在 OJ 上已经存在的题目不会被覆盖，请先在面板中核对。
- SyncOJ 一次只能发布一道题或一个比赛计划。预演的 `needs` 列出要在 `accept` 中写明的事项，`notes` 是提醒。

## `create-contest`

用比赛计划在 OJ 上创建比赛。题目要先发布。

| 请求 | 作用 |
|---|---|
| `connection`、`contest` | 连接与比赛计划的 id，必填 |
| `start` | 开始时间，例如 `2026-03-01T08:30`，必填。时区见[创建比赛](contests.md#创建比赛) |
| `hours` | 时长，单位为小时，可以是小数，必填 |
| `rule` | 赛制，取 `connections` 列出的值，必填 |
| `place` | HOJ 的团队或 Hydro 的域 |
| `pids` | 各题在 OJ 上的编号，默认使用发布记录，没有时使用 `spec.json` 的 `pid` |
| `groups` | 只对这些用户组开放，只用于 Hydro |
| `confirm`、`login` | 见上文 |

预演返回 `title`、`description` 与 `problems`。`problems` 中的 `published` 表示这台电脑有没有把它发布到那里的记录，没有时请先确认题目已经在 OJ 上。
执行成功后，`created` 中有比赛的 `id` 与 `url`。

- SyncOJ 不能创建场次，请在它的后台新建。
- 比赛创建后是否对选手可见，以及加题中途失败时怎样处理，见[创建比赛](contests.md#创建比赛)。

## 嵌入面板

本机的其他程序可以把独立面板放进自己网页的 `iframe`。默认不允许嵌入，要由启动面板的程序指定：

```bash
AHO_EMBED_ORIGIN=http://127.0.0.1:8123 algohone panel --root <工作台根目录> --port 0 --no-open
```

1. `AHO_EMBED_ORIGIN` 写自己网页的来源，只接受 `http://127.0.0.1:<端口>`。写成 `localhost`、其他地址或带路径时不生效，仍然禁止嵌入。
2. 从标准输出中读取 `http://127.0.0.1:<端口>/?token=…` 形式的地址，它含有令牌，不要写进日志。
3. 用这个地址作为 `iframe` 的 `src`。需要面板中的复制按钮时，给 `iframe` 加上 `allow="clipboard-write"`。
4. 面板回答的 `Content-Security-Policy` 中，`frame-ancestors` 是自己的来源时可以嵌入。旧版本或没有生效时是 `'none'`，请改用新窗口打开。

使用者也必须用 `http://127.0.0.1:<端口>` 打开外层网页，用 `localhost` 打开时浏览器会拒绝显示面板。外层网页本身不能再被其他来源的网页嵌入。
面板更新并重启后，地址、令牌与嵌入设置都不变。

面板能运行程序并发布题目，只应当允许自己信任的网页嵌入。令牌、Cookie 与来源的检查和单独打开时相同。

### 打开指定的页面

在地址末尾加上 `#` 与下面的参数，多个用 `&` 连接，例如 `…/?token=…#problem=dp%2Fbags&view=verify&bare`。在新窗口中打开时同样有效。

| 参数 | 作用 |
|---|---|
| `problem=<题目>` | 打开一道题，路径要做 URL 编码。没有这道题时会提示 |
| `view=<步骤>` | 与 `problem` 一起使用：`files` 文件、`write` 编写、`data` 数据、`verify` 验题、`publish` 发布、`git` 版本 |
| `contest=<比赛计划的 id>` | 打开一个比赛计划，没有时会提示 |
| `new` | 打开新建题目的表单 |
| `tab=<页面>` | 打开一个标签页：`overview`、`problems`、`oj`、`contests`、`templates`、`git`、`environments`、`update`、`help` |
| `bare` | 不显示面板顶部的标题与标签栏，也不显示通往「环境」「更新」页的按钮，由外层网页提供导航 |

切换页面时，重新设置 `iframe` 的 `src`：

- 第一次打开用带令牌的地址。之后可以只用 `http://127.0.0.1:<端口>/#…`，这样面板不会重新载入，切换更快。
- 每次都要写全参数，需要隐藏标签栏时每次都带上 `bare`。
- 没有保存的输入会丢失，正在运行的任务不受影响。

使用者在面板里转到别处时，地址中的参数会清除，只留下 `bare`，因此再次设置同一个地址仍然有效。外层网页从下面的消息得知面板里打开了哪一页。

### 与外层网页收发消息

设置了 `AHO_EMBED_ORIGIN` 并且面板在 `iframe` 中时，双方用 `postMessage` 收发消息。面板只发给这个来源，也只接受它的外层网页发来的消息。单独打开时不收发。
消息是一个对象，用 `type` 区分。不认识的 `type` 与字段应当忽略。

| 面板发出的消息 | 时机 | 字段 |
|---|---|---|
| `algohone:ready` | 页面每次载入后，可以开始接收消息 | `api` |
| `algohone:location` | 载入后，以及打开的页面或它的标题有变化时 | `api`、`link`、`title` |

- `link` 的写法与地址中 `#` 后面的参数相同，例如 `problem=dp%2Fbags&view=verify`，不含 `bare`。没有指定步骤、显示列表默认的一项时，不写出具体是哪一项。
- `title` 是给人看的标题，例如「背包 · 验题」，可以用作外层网页的标题。载入题目之前可能先发一次英文名。
- 收到 `algohone:location` 后只记下位置，不要再用它设置 `src`，否则会丢失没有保存的输入。

外层网页可以发送 `algohone:theme`，让面板跟随它的明暗与配色。收到 `algohone:ready` 时发一次，以后有变化时再发：

```js
window.addEventListener('message', (event) => {
  if (event.origin !== panelOrigin || event.source !== frame.contentWindow) return
  if (event.data.type === 'algohone:ready') {
    frame.contentWindow.postMessage({ type: 'algohone:theme', scheme: 'dark', colors: { page: '#101418', accent: '#4f8cff' } }, panelOrigin)
  }
})
```

| 字段 | 内容 |
|---|---|
| `scheme` | `light`、`dark` 或 `auto`，`auto` 跟随系统，默认为 `auto` |
| `colors` | 要改的颜色，值是 CSS 颜色，不能用 `var()`。不认识的名称与无效的颜色会忽略 |

`colors` 可以写 `page` 页面背景、`background` 卡片背景、`text` 正文、`textSecondary` 与 `textTertiary` 次要文字、`border` 与 `borderStrong` 边框、`accent` 强调色、`accentFill` 主要按钮的背景、`danger`、`warning` 与 `success`。

- 每条消息都完整替换上一条，没有写的颜色恢复为面板自己的。
- 主要按钮上的文字是白色，`accentFill` 要足够深。不写时与 `accent` 相同。
- 正文的颜色要与 `scheme` 相配，面板按它的深浅调整代码高亮与阴影。

嵌入时，面板不会自己弹出首次使用引导与更新提示，也不在「总览」页显示它们。使用者仍然可以在「总览」「帮助」与「更新」页自己打开。

## 验证情况

- 发布与创建比赛用模拟的 Hydro 与 SyncOJ 测试过，HOJ、DOMjudge、QDUOJ 与 UOJ 与面板使用同一套脚本，没有通过对外接口单独测试。
- 嵌入在 Linux 的 Chromium 中实测过。没有在 Firefox、Safari、Windows 与 macOS 上测试。
