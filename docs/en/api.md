# External interface

This page explains how other programs use AlgoHone: picking problems, reading problem data, publishing problems, creating contests, and embedding the panel in their own page. You do not need it if you only create problems in AlgoHone.

## Compatibility

- The commands, fields, values, environment variable, and addresses described on this page are stable. New interfaces, fields, and values may be added, but nothing is renamed, removed, or given another meaning.
- If an incompatible change cannot be avoided, `api` in the answers goes up by one and the changelog says so. It is now `1`.
- Callers should ignore fields they do not know. `message` and `output` are for people, in Chinese, and may change at any time, so do not parse them.
- There is no such promise for the panel's own HTTP interface, for the output of other `algohone` commands, or for where problem files other than `spec.json` are stored.

## How to call it

```bash
echo '{"problems": ["apple"]}' | algohone api problems --root <工作台根目录>
```

- The request is one JSON object in UTF-8, written to standard input, which must then be closed. It may be empty when there are no parameters.
- The answer is one line of JSON on standard output. Every answer has `api`, `ok`, and `message`, and also `error` if the request did not succeed.
- A request with an unknown field is refused, so that a misspelled name does not go unnoticed.
- Problems are written as paths relative to the workbench root, such as `dp/bags`, the same as `dir` in the answers.
- Publishing may take a few minutes. Do not set a short timeout or end the process halfway.

| `error` | Meaning | Exit code |
|---|---|---|
| `usage` | The request is wrong: a field is missing or misspelled, or the problem, connection, or contest plan does not exist | 2 |
| `login` | Not logged in, or the login failed | 1 |
| `blocked` | The dry run did not pass, so nothing can be executed. See `message` and the message of each problem | 1 |
| `changed` | The confirmation code is invalid, or something changed after the dry run. Nothing was executed, and the answer is a new dry run | 1 |
| `needs-accept` | Something still has to be named in `accept`. Nothing was executed, and the answer is a new dry run | 1 |
| `failed` | The execution failed, possibly after part of it was done. Go by `status` and `message` of each problem | 1 |

Older versions have no `api` command. They exit with code 2 and print nothing on standard output. Call `info` first to find out whether it is available.

## Dry run, then confirm

`publish` and `create-contest` write to the judge, so both take two steps:

1. Without `confirm`, only a dry run is done. In the answer, `stage` is `preview` and `confirm` is a confirmation code.
2. Show the dry run to the user. Once they agree, send the same request again with `confirm`. After the execution, `stage` is `done`.

The caller must let the user see the dry run and confirm it in person. It must not send the code back automatically.

- A code is valid for one hour and works once. Retrying after a timeout or interruption does not publish twice. Do a new dry run, and check the judge first.
- If the request, the local problems, or the online content differ from the dry run, nothing is executed and a new dry run is returned.
- `confirm` is `null` when nothing can be executed or nothing needs to be.

## Login

Connections are added in the OJ tab of the panel. The external interface cannot create them. Interfaces that need a login use the first of these that is available:

1. `login` in the request: `{"password": "…"}` or `{"token": "…"}`. It is used for this call only and never saved. SyncOJ accepts only `token`.
2. The [password remembered](panel.md#remember-password) when logging in from the panel.
3. The [environment variable](reference.md#environment-variables) named in the connection.

If you only logged in from the panel without choosing to remember the password, the login stays in the panel process and the external interface cannot use it.
If the SyncOJ administrator password is remembered, every call issues a new access token, so it is better to provide a token through `login` or the environment variable.

## Pick by criteria

Picking uses an existing command, see [Pick problems by criteria](contests.md#pick-problems-by-criteria):

```bash
algohone pick 2:4-6:贪心,堆 1:7- --save "春季训练赛" --json --root <工作台根目录>
```

| Field | Content |
|---|---|
| `ok`, `message` | Whether enough problems were found, and an explanation for people |
| `problems` | The picked problems, in contest order |
| `groups` | The result of each group: `problems`, how many are `missing`, and how many were `skipped` for each reason |
| `id` | The id of the saved contest plan, only with `--save` and when enough problems were found |

If there are not enough problems, the exit code is 1 and nothing is saved. If the criteria are wrong, the exit code is 2, the error is on standard error, and standard output is empty.

## `info`

Returns the AlgoHone `version`, the workbench `root`, and the names of the available `operations`.

## `problems`

Reads problem data without changing any file.

| Request | Effect |
|---|---|
| `problems` | Read only these problems. All of them by default |
| `content` | `true` adds the full text of the statement, the editorial, and every solution. `false` by default |

`problems` in the answer has one entry per problem:

| Field | Content |
|---|---|
| `dir`, `path` | The path relative to the workbench root, and the absolute path |
| `title`, `pid`, `difficulty` | Title, problem ID, and difficulty, `null` if not filled in |
| `tags`, `topics` | The tags written in `spec.json`, and the same tags with aliases resolved to names in the topic list. Tags not in the list stay as they are |
| `ready` | Whether the statement, model solution, and data are all there. Only such problems can be picked |
| `verified` | Verification result: `none` if never verified, `ok`, `failed`, `stale` if something changed afterwards, `pending` if to be retested |
| `statement`, `editorial` | The files of the statement and the editorial, relative to the problem directory, `null` if missing |
| `solutions` | The solutions, model solution first, see the next table |
| `publications` | Where it has been published: `connection`, `oj`, `base`, `place`, `pid`, `at`, and whether the local problem has changed since, `outdated`. `oj` is `null` if the connection was deleted or its address changed |
| `contests` | The ids of the contest plans that contain this problem |
| `statementText`, `editorialText` | The full text, only when `content` is `true`, `null` if missing |

| Field of a solution | Content |
|---|---|
| `path`, `language` | The file, relative to the problem directory; `cpp`, `c`, `java`, `python`, or `kotlin` |
| `role` | `std` for the model solution, `brute` for a brute-force solution, `wrong` for a wrong solution |
| `expect` | The expected results, such as `["WA", "TLE"]` |
| `score` | The expected score `[最低, 最高]` (lowest, highest), absent if not filled in |
| `kind` | The kind of wrong solution: `detail`, `idea`, `slow`, or `close`, absent if not filled in |
| `code` | The full text, only when `content` is `true` |

Publishing records are kept on this computer only. A problem published with a script is recorded only after it has been compared in the panel once.

## `topics`

Reads the topic list and the difficulty levels. The request may name a [template preset](presets.md#template-presets) by id in `preset`. The one in use is the default.

| Field | Content |
|---|---|
| `preset` | `id` and `name` of the preset |
| `levels` | Difficulty levels from easy to hard: `name`, `min`, `max` |
| `groups` | Topic categories: `id`, `name` |
| `topics` | Topics: `id`, `name`, `aliases`, the category name `group`, `difficulty`, whether new problems may use it `included`, and whether the user added it `custom` |

The `id` stays the same when a topic is renamed.

## `contests`

Lists the contest plans: `id`, `title`, `problems`, and `updatedAt`.

## `connections`

Lists the judge connections, without passwords or login data:

| Field | Content |
|---|---|
| `id`, `name` | The id and name of the connection |
| `oj` | `hydro`, `hoj`, `syncoj`, `domjudge`, `qduoj`, or `uoj` |
| `base`, `user` | Address and user name |
| `active` | Whether it is the default connection |
| `signedIn` | Whether login data is available. It is not checked for expiry |
| `rules` | The contest rules that can be used. If empty, contests cannot be created |
| `places` | Whether `places` can list its places |

## `places`

Lists the places a connection can publish to: HOJ teams, other Hydro domains, or SyncOJ sessions. The request has `connection` and optionally `login`.
Each place has an `id` and a `name`. Sessions also have a `status`.

## `publish`

Publishes new problems, or updates problems that are already published.

| Request | Effect |
|---|---|
| `connection` | The id of the connection, required |
| `problems` or `contest` | The problems to publish, or the id of a contest plan. Only one of the two |
| `place` | The id of the place. Required for SyncOJ. Without it, HOJ and Hydro publish to the whole site or to the domain of the connection |
| `accept` | Only for SyncOJ: `overwrite` to replace a problem of the same name in the session, `running` to change a session in progress |
| `confirm`, `login` | See above |

`items` in the answer has one entry per problem:

| Field | Content |
|---|---|
| `problem` | The problem |
| `change` | `create`, `update`, `same` if it matches the online problem, or `blocked` if it cannot be published |
| `pid` | The problem ID on the judge, `null` in the dry run if the judge assigns it |
| `message` | Explanation |
| `changes`, `warnings` | What an update would change, and warnings. Only in the dry run |
| `status` | The result: `ok`, `failed`, `same` if there was nothing to publish, `not-run` if it was not executed. Only after execution |

- New problems are hidden from contestants. SyncOJ is the exception, where the session decides visibility.
- If one problem is `blocked`, the whole request cannot be executed. Fix that problem or leave it out.
- Updates keep extra test data found online. A problem that was never published from here is not overwritten if its ID already exists on the judge. Compare it in the panel first.
- SyncOJ takes one problem or one contest plan at a time. In the dry run, `needs` lists what has to be named in `accept`, and `notes` are reminders.

## `create-contest`

Creates a contest on the judge from a contest plan. The problems must be published first.

| Request | Effect |
|---|---|
| `connection`, `contest` | The ids of the connection and the contest plan, required |
| `start` | The start time, such as `2026-03-01T08:30`, required. For the time zone, see [Create the contest](contests.md#create-the-contest) |
| `hours` | The length in hours, which may be a decimal, required |
| `rule` | The contest rule, one of the values listed by `connections`, required |
| `place` | A HOJ team or a Hydro domain |
| `pids` | The ID of each problem on the judge. By default the publishing records are used, and then `pid` in `spec.json` |
| `groups` | Open the contest only to these user groups, Hydro only |
| `confirm`, `login` | See above |

The dry run returns `title`, `description`, and `problems`. There, `published` says whether this computer has a record of publishing the problem to that place. If not, make sure first that the problem is on the judge.
After success, `created` has the `id` and `url` of the contest.

- SyncOJ sessions cannot be created this way. Create them in its admin pages.
- For whether contestants can see the new contest, and what happens if adding a problem fails halfway, see [Create the contest](contests.md#create-the-contest).

## Embed the panel

Another program on your computer can put the standalone panel in an `iframe` on its own page. This is not allowed by default. The program that starts the panel has to ask for it:

```bash
AHO_EMBED_ORIGIN=http://127.0.0.1:8123 algohone panel --root <工作台根目录> --port 0 --no-open
```

1. Set `AHO_EMBED_ORIGIN` to the origin of your page. Only `http://127.0.0.1:<port>` is accepted. With `localhost`, another address, or a path, it has no effect and embedding stays forbidden.
2. Read the address of the form `http://127.0.0.1:<port>/?token=…` from standard output. It contains a token, so do not write it to a log.
3. Use this address as the `src` of the `iframe`. If you need the copy buttons in the panel, add `allow="clipboard-write"` to the `iframe`.
4. Embedding works if `frame-ancestors` in the panel's `Content-Security-Policy` header is your origin. In older versions, or if the setting had no effect, it is `'none'`. Open the panel in a new window instead.

The user must also open the outer page at `http://127.0.0.1:<port>`. With `localhost`, the browser refuses to show the panel. The outer page itself must not be embedded in a page from another origin.
The address, the token, and the embedding setting stay the same when the panel restarts after an update.

The panel can run programs and publish problems, so only allow a page that you trust. The token, cookie, and origin checks are the same as when the panel is opened on its own.

### Open a given page

Add `#` and the parameters below to the end of the address, joined with `&`, for example `…/?token=…#problem=dp%2Fbags&view=verify&bare`. This also works in a new window.

| Parameter | Effect |
|---|---|
| `problem=<problem>` | Open a problem. The path must be URL-encoded. If it does not exist, a message says so |
| `view=<step>` | Used with `problem`: `files`, `write`, `data`, `verify`, `publish`, or `git` for its versions |
| `contest=<contest plan id>` | Open a contest plan. If it does not exist, a message says so |
| `new` | Open the form for a new problem |
| `tab=<page>` | Open a tab: `overview`, `problems`, `oj`, `contests`, `templates`, `git`, `environments`, `update`, or `help` |
| `bare` | Hide the title and tab bar at the top of the panel, and the buttons that lead to the Environments and Update tabs. The outer page provides the navigation |

To switch to another page, set the `src` of the `iframe` again:

- Open the panel with the address that contains the token first. After that, `http://127.0.0.1:<port>/#…` is enough. The panel then does not reload, so switching is faster.
- Write all parameters every time, including `bare` if the tab bar should stay hidden.
- Input that was not saved is lost. Running tasks are not affected.

When the user moves elsewhere inside the panel, the parameters are removed from the address and only `bare` is kept, so setting the same address again still works. The messages below tell the outer page which page is open in the panel.

### Exchange messages with the outer page

When `AHO_EMBED_ORIGIN` is set and the panel is in an `iframe`, the two exchange messages with `postMessage`. The panel sends only to this origin, and accepts only messages from its outer page at this origin. Nothing is exchanged when the panel is opened on its own.
A message is an object whose `type` tells what it is. Ignore every `type` and field you do not know.

| Message from the panel | When | Fields |
|---|---|---|
| `algohone:ready` | Every time the page has loaded and can receive messages | `api` |
| `algohone:location` | After loading, and when the open page or its title changes | `api`, `link`, `title` |

- `link` is written like the parameters after `#` in an address, for example `problem=dp%2Fbags&view=verify`, without `bare`. If no step was chosen, or a list shows its default entry, it does not say which one.
- `title` is for people, in Chinese, for example 「背包 · 验题」, and can be used as the title of the outer page. Before the problems have loaded, the English name may be sent first.
- After `algohone:location`, only remember the place. Do not set `src` to it, or input that was not saved is lost.

The outer page can send `algohone:theme` to make the panel follow its light or dark theme and its colors. Send it on `algohone:ready`, and again when something changes:

```js
window.addEventListener('message', (event) => {
  if (event.origin !== panelOrigin || event.source !== frame.contentWindow) return
  if (event.data.type === 'algohone:ready') {
    frame.contentWindow.postMessage({ type: 'algohone:theme', scheme: 'dark', colors: { page: '#101418', accent: '#4f8cff' } }, panelOrigin)
  }
})
```

| Field | Content |
|---|---|
| `scheme` | `light`, `dark`, or `auto`. `auto` follows the system and is the default |
| `colors` | The colors to change, as CSS colors without `var()`. Unknown names and invalid colors are ignored |

`colors` can have `page` for the page background, `background` for cards, `text`, `textSecondary` and `textTertiary` for less important text, `border` and `borderStrong`, `accent`, `accentFill` for the background of primary buttons, `danger`, `warning`, and `success`.

- Each message replaces the one before it completely. Colors that are left out go back to the panel's own.
- The text on primary buttons is white, so `accentFill` has to be dark enough. It is the same as `accent` by default.
- The text color has to match `scheme`. The panel adjusts code highlighting and shadows to its lightness.

When embedded, the panel does not open the first-start guide or the update prompt by itself, and does not offer them in the Overview tab. The user can still open them in the Overview, Help, and Update tabs.

## What has been tested

- Publishing and creating contests were tested with simulated Hydro and SyncOJ servers. HOJ, DOMjudge, QDUOJ, and UOJ use the same scripts as the panel and were not tested separately through the external interface.
- Embedding was tested in Chromium on Linux. It was not tested in Firefox, Safari, Windows, or macOS.
