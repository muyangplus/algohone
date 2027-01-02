# External interface

This page explains how other programs use AlgoHone: picking problems, reading problem data, publishing problems, creating contests, using the other features of the panel, limiting permissions with access tokens, and embedding the panel in their own page. You do not need it if you only create problems in AlgoHone.

## Compatibility

- The commands, fields, values, environment variable, and addresses described on this page are stable. New interfaces, fields, and values may be added, but nothing is renamed, removed, or given another meaning.
- If an incompatible change cannot be avoided, `api` in the answers goes up by one and the changelog says so. It is now `1`.
- Callers should ignore fields they do not know. `message` and `output` are for people, in Chinese, and may change at any time, so do not parse them.
- `result` and `preview` come straight from the panel. Their structure may change between versions and is not part of this promise. They are suited for showing to the user, and programs that read them must tolerate missing fields.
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
| `token` | The [access token](#access-tokens) is wrong or has been revoked | 1 |
| `token-expired` | The access token has expired | 1 |
| `forbidden` | The access token does not have this permission | 1 |
| `scope` | Outside what the access token covers, for example another workbench root | 1 |

Older versions have no `api` command. They exit with code 2 and print nothing on standard output. Call `info` first to find out whether it is available.

## Dry run, then confirm

`publish` and `create-contest` write to the judge, so both take two steps. So do the [other features of the panel](#other-features-of-the-panel) that are marked as needing confirmation:

1. Without `confirm`, only a dry run is done. In the answer, `stage` is `preview` and `confirm` is a confirmation code.
2. Show the dry run to the user. Once they agree, send the same request again with `confirm`. After the execution, `stage` is `done`.

The caller must let the user see the dry run and confirm it in person. It must not send the code back automatically.

- A code is valid for one hour and works once, only for the same interface, the same request, and the same access token. Retrying after a timeout or interruption does not publish twice. Do a new dry run, and check the judge first.
- If the request, the local problems, or the online content differ from the dry run, nothing is executed and a new dry run is returned.
- `confirm` is `null` when nothing can be executed or nothing needs to be.

## Access tokens

When another program or an agent uses the interface, you can give it an access token that limits what it can do. Without a token nothing is limited or logged.

```bash
algohone token create --root <工作台根目录>
```

1. Run the command above in a terminal yourself and enter the name, the permissions, and how long the token is valid. Tokens can only be issued this way. Other programs cannot do it for you, and an existing token cannot be used to issue another.
2. The token is shown only once, and AlgoHone keeps only its hash. Give it to the caller in the environment variable `AHO_API_TOKEN`. Do not write it into project files, logs, or command arguments.
3. `algohone token` lists the tokens, `algohone token revoke <编号>` revokes one immediately, and `algohone token log` shows recent calls.

| Permission | What it allows |
|---|---|
| `read_problems` | Read the problem list, check results, topics, contest plans, connections, settings, and version history, without the full text of statements and code |
| `read_content` | Read the full text of statements, editorials, code, and changes |
| `edit_problems` | Create and import problems, change difficulty, tags, and statement settings, and save review results |
| `run_checks` | Check, judge, verify, stress test, and measure speed |
| `build` | Build packages, contest material, and statements for blind reviews |
| `manage_contests` | Create, change, and delete contest plans |
| `publish` | Compare, publish, and update problems on a judge |
| `create_contest` | Create contests on a judge |
| `read_scores` | Fetch and analyze contest results |
| `manage_settings` | Change template presets, topics, the contest series, and judging settings |
| `manage_git` | Save, restore, and push problem versions, and change where they are kept |
| `propose` | Hand in suggestions, which the user accepts or rejects in the panel |

- A token works only for the workbench root it was issued for. It is valid for 30 days by default, or 7 days if it allows writing, and can also be issued without expiry.
- Permissions added in later versions are not given to existing tokens.
- If `AHO_API_TOKEN` is set but invalid or empty, every interface refuses to run. It is not treated as if there were no token.
- With a token, publishing and similar operations still take a [dry run and then confirmation](#dry-run-then-confirm).
- Every call with a token is logged with the time, the name of the token, the interface, the target, and the result, including refused calls. Tokens, passwords, and code are not logged.
- With both `edit_problems` and `run_checks`, the program that holds the token can change programs in a problem and run them.

Tokens prevent mistakes and leave a record. They do not protect against malicious programs on your computer: a program that runs under your account can read and write these files directly.
They also limit only `algohone api`, not the other `algohone` commands.

## Login

Connections are added in the OJ tab of the panel. The external interface cannot create them. Interfaces that need a login use the first of these that is available:

1. `login` in the request: `{"password": "…"}` or `{"token": "…"}`. It is used for this call only and never saved. AlgoGauge accepts only `token`.
2. The [password remembered](panel.md#remember-password) when logging in from the panel, not available once a master password is set.
3. The [environment variable](reference.md#environment-variables) named in the connection.

If you only logged in from the panel without choosing to remember the password, the login stays in the panel process and the external interface cannot use it.
If the AlgoGauge administrator password is remembered, every call issues a new access token, so it is better to provide a token through `login` or the environment variable.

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

Returns the AlgoHone `version`, the workbench `root`, and the names of the available `operations`. With a token, `operations` lists only what the token can use.
`token` describes the access token in use: `id`, `name`, `scopes`, `root`, and `expiresAt`, which is `null` if it does not expire.
`permissions` is the same as `scopes`, and `expires_at` is the same time as `expiresAt`, written as `2026-03-01T08:30:00Z`, so they can be handled like the token interfaces of other programs. Available since 0.11.2.
Without a token, `token` is `null`. This interface needs no permission.

## Permissions of each interface

| Interface | Permission |
|---|---|
| `topics`, `contests`, `connections`, `places` | `read_problems` |
| `problems` | `read_problems`, and also `read_content` when `content` is `true` |
| `pick` | `read_problems`, and also `manage_contests` with `save` |
| `publish` | `publish` |
| `create-contest` | `create_contest` |
| `propose` | `propose` |

The permissions of the others are listed in [Other features of the panel](#other-features-of-the-panel).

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

Lists the places a connection can publish to: HOJ teams, other Hydro domains, or AlgoGauge sessions. The request has `connection` and optionally `login`.
Each place has an `id` and a `name`. Sessions also have a `status`.

## `publish`

Publishes new problems, or updates problems that are already published.

| Request | Effect |
|---|---|
| `connection` | The id of the connection, required |
| `problems` or `contest` | The problems to publish, or the id of a contest plan. Only one of the two |
| `place` | The id of the place. Required for AlgoGauge. Without it, HOJ and Hydro publish to the whole site or to the domain of the connection |
| `accept` | Only for AlgoGauge: `overwrite` to replace a problem of the same name in the session, `running` to change a session in progress |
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

- A problem that was published here and later deleted on the judge is `create` in the dry run. After you confirm, it is created again with its previous ID, except on UOJ, which assigns a new one.
- New problems are hidden from contestants. AlgoGauge is the exception, where the session decides visibility.
- If one problem is `blocked`, the whole request cannot be executed. Fix that problem or leave it out.
- Updates keep extra test data found online. A problem that was never published from here is not overwritten if its ID already exists on the judge. Compare it in the panel first.
- AlgoGauge takes one problem or one contest plan at a time. In the dry run, `needs` lists what has to be named in `accept`, and `notes` are reminders.

## `create-contest`

Creates a contest on the judge from a contest plan. The problems must be published first.

| Request | Effect |
|---|---|
| `connection`, `contest` | The ids of the connection and the contest plan, required |
| `start` | The start time, such as `2026-03-01T08:30`, required. Date and time must be separated by `T`, and dates that do not exist are rejected. For the time zone, see [Create the contest](contests.md#create-the-contest) |
| `hours` | The length in hours, which may be a decimal, required |
| `rule` | The contest rule, one of the values listed by `connections`, required |
| `place` | A HOJ team or a Hydro domain |
| `pids` | The ID of each problem on the judge. By default the publishing records are used, and then `pid` in `spec.json` |
| `groups` | Open the contest only to these user groups, Hydro only |
| `confirm`, `login` | See above |

The dry run returns `title`, `description`, and `problems`. There, `published` says whether this computer has a record of publishing the problem to that place. If not, make sure first that the problem is on the judge.
After success, `created` has the `id` and `url` of the contest.

- AlgoGauge sessions cannot be created this way. Create them in its admin pages.
- For whether contestants can see the new contest, and what happens if adding a problem fails halfway, see [Create the contest](contests.md#create-the-contest).

## `pick`

The same as the command `algohone pick`, with the criteria in JSON, so that it can be used with a token.

| Request | Effect |
|---|---|
| `groups` | The criteria of each group, required: the number of problems `count`, the difficulty as `min` and `max` or as the name of a `level`, and `tags`, of which a problem needs at least one |
| `repeat` | `true` allows problems that are already in another contest plan |
| `save` | A contest title. If enough problems are found, they are saved as a new contest plan |

The answer has the fields listed in [Pick by criteria](#pick-by-criteria). If there are not enough problems, `error` is `failed` and nothing is saved.

## `propose`

Hands in suggestions, which are written only after the user [confirms them in the panel](panel.md#confirm-suggestions-from-an-agent). The request has `kind`, `items`, and optionally `note`, written as for the MCP tool `algohone_propose`.
In the answer, `kept` is the number of suggestions saved, and `same` the number left out because they change nothing.

## Other features of the panel

Most features of the panel can be called too. The tables below list the names and fields. Problems are paths relative to the workbench root, and `?` marks what can be left out.
The answer has `output`, and the `id` of an item that was created or changed. Everything else is in `result`. A call returns only when it has finished, which can take tens of minutes for verification and batch checking.
Interfaces marked as needing confirmation take a [dry run and then confirmation](#dry-run-then-confirm). What would be affected is in `preview`.

### Read

| Interface | Request | Effect | Permission |
|---|---|---|---|
| `checks` | `dir` | The last result of each check of a problem, and whether something changed since | `read_problems` |
| `settings` | | The list of template presets, and the settings for retests, timeouts, reference machines, and batch checking | `read_problems` |
| `preset` | `id?` | The settings and templates of a template preset, by default the one in use | `read_problems` |
| `git` | | The repository that holds the versions, and unsaved changes of each problem | `read_problems` |
| `git-versions` | `dir` | The saved versions of a problem | `read_problems` |
| `git-diff` | `dir`, `version?` | What a version changed, by default the unsaved changes | `read_content` |
| `similar` | `dir` | The text and the websites for a duplicate search. Nothing is sent | `read_content` |
| `review` | `dir`, `items?`, `report?` | The last review result. With `items` it returns the review instructions, with `report` it saves a result | `read_content`, and also `edit_problems` to save |
| `doctor` | | Check the environment | `read_problems` |
| `oj-test` | `connection` | Whether the address of the judge can be reached, without logging in | `read_problems` |
| `contest-analysis` | `id` | The last post-contest analysis of a contest plan | `read_scores` |
| `contest-analyze` | `id`, and `table` or `connection`, `contest`, `login?` | Analyze a score sheet, or fetch the results from the judge first. `table` has `name` and Base64 `data`, and `contest` is the ID or address of the contest on the judge | `read_scores` |

### Check and package

| Interface | Request | Effect | Permission |
|---|---|---|---|
| `check` | `dir` | Check whether a problem is complete | `run_checks` |
| `judge` | `dir`, `source?`, `timeLimitMs?` | Judge locally, by default the model solution. With a token, `source` must be a file in the workbench root | `run_checks` |
| `verify` | `dir` | Verify the solutions | `run_checks` |
| `validate` | `dir` | Check every input with the validator | `run_checks` |
| `stress` | `dir`, `source?`, `rounds?` | Stress testing, with the same limit on `source` as `judge` | `run_checks` |
| `batch-check` | `dirs`, `steps`, `rerun?` | Batch checking. `steps` can have `data`, `validate`, `verify`, `stress`, `check` | `run_checks`. With `data` it overwrites existing data, so it also needs `edit_problems` and confirmation |
| `speed-check` | | Measure the speed of this computer | `run_checks` |
| `build` | `dir`, `target` | Build a package. `target` is the same as `--target` of `algohone build` | `build` |
| `batch-build` | `dirs`, `target` | Build packages of several problems | `build` |
| `contest-build` | `id` | Build a whole contest | `build` |
| `batch-contest-build` | `ids` | Build several contests | `build` |
| `contest-solutions` | `id` | Export the merged editorials of a contest | `build` |
| `blind-export` | `dirs` | Export statements for a blind review | `build` |

### Problems and contest plans

| Interface | Request | Effect | Permission | Confirm |
|---|---|---|---|---|
| `problem-create` | `dir`, `title`, `type`, `difficulty?`, `tags`, `timeMs`, `memoryMb` | Create a problem. `type` is `traditional`, `spj`, or `interactive` | `edit_problems` | |
| `import` | `file` | Import a package. With a token, only files inside the workbench root | `edit_problems` | |
| `problems-edit` | `dirs`, `difficulty?`, `add?`, `remove?` | Change the difficulty, and add or remove tags | `edit_problems` | Yes |
| `statement-save` | `dir`, `hide`, `misleading` | The parts a statement leaves out, and whether sample explanations mislead | `edit_problems` | |
| `tag-settle` | `tag`, `change` | Settle a tag that is not in the topic list | `edit_problems`, `manage_settings` | Yes |
| `generate` | `dir`, `answersOnly?` | Regenerate the data, or only the answers | `edit_problems`, `run_checks` | Yes |
| `contest-save` | `id`, `title`, `problems`, `preset?`, `subtitle?`, `level?`, `time?` | Create a contest plan, or change it if the `id` exists | `manage_contests` | |
| `contest-delete` | `id` | Delete a contest plan. Contests on the judge stay | `manage_contests` | Yes |
| `oj-compare` | `connection`, `dir`, `pid?`, `place?`, `login?` | Compare the online problem with the local one | `publish` | |
| `oj-next-ids` | `connection`, `dirs`, `place?`, `login?` | The IDs that new problems would get | `publish` | |

### Settings

All of them need `manage_settings`. With `retag`, `topic-save` and `topic-merge` change the tags of problems and also need `edit_problems`.

| Interface | Request | Effect | Confirm |
|---|---|---|---|
| `preset-use` | `id` | Switch to a template preset | |
| `preset-copy` | `id`, `name` | Copy a template preset | |
| `preset-rename` | `id`, `name` | Rename it | |
| `preset-delete` | `id` | Delete a template preset | Yes |
| `preset-save` | `id`, `item`, `value` | Change one item, or restore its default when `value` is `null`. `item` is `rules`, `parts`, `cover`, `levels`, or the name of a template | Yes |
| `topic-save` | `preset`, `topic?`, `name`, `aliases`, `difficulty`, `included?`, `group?`, `retag?` | Add a topic, or change the one given in `topic` | Yes |
| `topic-merge` | `from`, `into`, `retag?` | Merge topics into another one | Yes |
| `topics-include` | `preset`, `topics`, `included` | Whether new problems may use these topics | |
| `topic-delete` | `topic` | Delete a topic that the user added | Yes |
| `topic-group-save` | `group?`, `name`, `color` | Add or change a topic category | |
| `topic-group-delete` | `group` | Delete a category. Its topics stay | Yes |
| `topic-group-reset` | | Restore the default categories | Yes |
| `series-use` | `series` | Choose the contest series | Yes |
| `retest-save` | `settings` | Settings for automatic retests | |
| `judging-save` | `settings` | Settings for deciding timeouts | |
| `machine-use` | `id` | Choose the reference machine. `null` follows the contest series | |
| `machine-add` | `name`, `result` | Add a speed result from someone else | |
| `machine-remove` | `id` | Delete a reference machine | Yes |
| `oj-languages` | `connection`, `login?` | Read the languages of the judge into the language mapping of the connection | |
| `oj-languages-save` | `connection`, `choice`, `login?` | Change the language mapping. `null` turns it off | Yes |
| `oj-levels-save` | `connection`, `levels` | Change the [difficulty levels](panel.md#difficulty-levels) of HOJ. Each level has `upTo`, `level`, and `name`. `null` restores the default | Yes |

### Problem versions

All of them need `manage_git`. See [Save problem versions](panel.md#save-problem-versions) for what they do.

| Interface | Request | Effect | Confirm |
|---|---|---|---|
| `git-init` | | Start keeping versions | |
| `git-save` | `dir?`, `dirs?`, `message?`, `data?`, `ignored?` | Save a version, by default of every changed problem | |
| `git-restore` | `dir`, `version` | Restore an older version of a problem. The current content is saved first | Yes |
| `git-push` | | Push to the remote repository | Yes |
| `git-remote` | `url` | Change the remote repository. An empty string turns it off | Yes |
| `git-move` | `path` | Change where the versions are kept | Yes |
| `git-copy` | `path` | Keep a second copy of the versions. An empty string stops it | Yes |
| `git-relocate` | `path` | Copy problems and versions to a new workbench root | Yes |

### What is not available

- Adding, changing, and deleting judge connections: with another address, a remembered password could be sent elsewhere.
- Logging in, and saving or clearing passwords: a login for one call goes into `login` of the request.
- Issuing, revoking, and listing access tokens.
- Connecting and disconnecting agents, and updating the program.
- Accepting or rejecting suggestions in the panel, and sending instructions to agents.
- Settings that only affect how the panel looks.

## Embed the panel

Another program on your computer can put the standalone panel in an `iframe` on its own page. This is not allowed by default. The program that starts the panel has to ask for it:

```bash
AHO_EMBED_ORIGIN=http://127.0.0.1:8123 algohone panel --root <工作台根目录> --port 0 --no-open
```

1. Set `AHO_EMBED_ORIGIN` to the origin of your page. Only `http://127.0.0.1:<port>` is accepted. With `localhost`, another address, or a path, it has no effect and embedding stays forbidden.
2. Read the address of the form `http://127.0.0.1:<port>/?token=…` from standard output. It contains a token, so do not write it to a log.
3. Use this address as the `src` of the `iframe`. If you need the copy buttons in the panel, add `allow="clipboard-write"` to the `iframe`.
4. Embedding works if `frame-ancestors` in the panel's `Content-Security-Policy` header is your origin. In older versions, or if the setting had no effect, it is `'none'`. Open the panel in a new window instead.

When embedded, the panel's sidebar moves to the top as a single row by default. The row is 50 pixels high and doesn't show the panel's name. The user can [choose another style](panel.md#tabs) in the panel. The choice is saved in the panel's data directory, so it still applies when the port changes.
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

- Access tokens were tested on Linux, not on Windows or macOS.
- Publishing and creating contests were tested with simulated Hydro and AlgoGauge servers, and publishing problems also on a locally hosted AlgoGauge 0.16.0. HOJ, DOMjudge, QDUOJ, and UOJ use the same scripts as the panel and were not tested separately through the external interface.
- Embedding was tested in Chromium on Linux. It was not tested in Firefox, Safari, Windows, or macOS.
