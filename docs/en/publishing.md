# Packaging and publishing

This page explains what is supported on each judge, and how to package, publish, and update problems. For creating contests and analyzing results, see [Contests](contests.md).
In the commands, `apple` is a problem directory. For `<skill-dir>`, see [Where the skill directory is](installation.md#where-the-skill-directory-is).

## Supported judges

| Judge | Packaging | Publishing |
|---|---|---|
| Hydro | Supported | Panel or script |
| HOJ | Supported | Panel or script |
| AlgoGauge | Supported, native format | Panel or script, or import manually in the AlgoGauge admin site |
| DOMjudge, QDUOJ, UOJ Community Edition | Supported, with differences | Panel or script, or import manually on the judge's website |
| HUSTOJ, Luogu, DMOJ | Supported, with differences | Import manually on the judge's website |

Apart from Hydro and HOJ, judges differ in how they support statements, scores, subtasks, checkers, and interactive problems,
see the [comparison table in the generator notes](../../skills/algohone/generator/README.md#其他-ojbuild_oj_packagepy) (Chinese).

### What has been verified

| Judge | Where it was verified |
|---|---|
| Hydro 5.1.5 and 4.19.1, HOJ | Publishing, comparing, updating, and creating contests on locally hosted instances, not on production sites |
| HOJ teams | Publishing, comparing, updating, and creating contests in a team on a locally hosted instance (April 2024 version). No submissions were judged |
| Hydro domains | Publishing, comparing, updating, and creating contests with an account that may create problems in one domain only, on a locally hosted 5.1.5 |
| AlgoGauge | Packages on a 0.6.0 test instance, publishing problems on a locally hosted 0.16.0 |
| DOMjudge 9.0.3, QDUOJ, UOJ Community Edition | Publishing, comparing, updating, and creating contests on locally hosted instances. QDUOJ and UOJ were images from 2021 and 2019. Not verified on production sites |
| DMOJ judge 4.1.0 | Packages judged on a locally hosted instance |
| HUSTOJ, Luogu | Not verified on a real instance |

Before publishing to your own judge for the first time, try it with a problem hidden from contestants and check the result on the website.

## Packaging

Select a target judge in the Problems (题目) tab of the panel and click build, or run `algohone build apple --target <judge>`. You can also run the scripts directly and verify the package afterwards:

```bash
# Hydro
python <skill-dir>/generator/build_package.py apple --out apple.zip
python <skill-dir>/generator/verify_package.py apple.zip

# HOJ
python <skill-dir>/generator/build_hoj_package.py apple --out apple-hoj.zip
python <skill-dir>/generator/verify_hoj_package.py apple-hoj.zip

# Other judges: syncoj, hustoj, qduoj, luogu, uoj, domjudge, dmoj
python <skill-dir>/generator/build_oj_package.py apple --target luogu --out apple-luogu.zip
```

When packaging for other judges, watch for two marks in the output:

- `[note]` is something to do by hand after importing, such as pasting the statement;
- `[error]` means that the target judge cannot judge this problem correctly, and no file is generated.

### AlgoGauge

```bash
# One problem
python <skill-dir>/generator/build_oj_package.py apple --target syncoj --out apple-syncoj.zip

# A whole contest in one package, imported in the given order
python <skill-dir>/generator/build_oj_package.py apple pear plum --target syncoj --out contest-syncoj.zip
```

To publish it, see [Publish to AlgoGauge](#publish-to-algogauge). You can also import this zip into a contest in the AlgoGauge admin site, where the format is detected automatically.
Packages need AlgoGauge 0.7.0 or later. They include subtask dependencies, the stack limit, the statement, samples, and attachments.
For how settings are mapped, see the [generator notes](../../skills/algohone/generator/README.md#算衡) (Chinese).

### Language time limits and compiler options

Local judging uses [`timeFactors` and `compile.cpp`](spec.md#limits-and-io) in `spec.json`. Not every judge can be set up the same way, and `[note]` lines tell you what was not written to the package:

| Judge | Time limit per language | C++ standard and optimization level |
|---|---|---|
| Hydro | Written to the package | Chosen by the contestant when submitting |
| HOJ | Always 2 times the time and memory for languages other than C and C++, cannot be changed | C++14, 17, and 20 are allowed, each without optimization and with `-O2`. Chosen by the contestant |
| AlgoGauge | Only C and C++, so there is no difference | Written to the package |
| HUSTOJ, DOMjudge | Decided by the server settings | Decided by the server settings |
| QDUOJ, Luogu, UOJ, DMOJ | Decided by the judge | Chosen by the judge or the contestant |

By default, every C++ version is allowed on HOJ. The language named `C++` there is C++14 without optimization. To allow only some versions, name them in `languages`, for example `["C++ With O2", "C++ 17 With O2"]`,
or set a [language mapping](panel.md#language-mapping) for the connection in the panel. Problems published by 0.11.2 or earlier may allow only `C++`. Updates keep what is set on the website, so add the others there.

When exporting to LemonLime, the compiler configuration is chosen from `compile.cpp`, for example "C++20 O2". LemonLime must have a configuration with the same name in its compiler settings.

## Publish to Hydro

To publish Hydro and HOJ problems from the panel, see [Connect a judge and publish](panel.md#connect-a-judge-and-publish). The script is used as follows. Provide credentials through environment variables, never on the command line:

```bash
export HYDRO_PASSWORD='your-password'

# Only check whether you can log in
python <skill-dir>/hydro-bridge/publish_problem.py \
    --base https://hydro.example.com --user <account> --check-login

# Do a dry run first, then remove --dry-run
python <skill-dir>/hydro-bridge/publish_problem.py --problem-dir apple \
    --base https://hydro.example.com --user <account> --hidden --dry-run
```

In PowerShell, set the environment variable with `$env:HYDRO_PASSWORD = "<your-password>"`.
You can also use the cookie from a browser login, in the variable `HYDRO_COOKIE`.

If the problem ID already exists, the script stops and does not overwrite the problem. To change a published problem, see [Update a published problem](#update-a-published-problem).

## Publish to HOJ

```bash
export HOJ_PASSWORD='your-password'

python <skill-dir>/hoj-bridge/publish_problem.py --problem-dir apple \
    --base https://hoj.example.com --user <account> --dry-run
```

- By default the script uses the admin import API, which requires root.
- Without root, add `--direct`, which requires problem administrator or administrator permission. `--hidden` only works this way. The panel uses this method.
- If you already have a token from the website, set `HOJ_TOKEN`. You then need no account or password.

### Publish to a team

Problems in a team (团队) are visible only to its members, which suits a class or a school team. The account only needs to be a team administrator, without access to the admin site.

In the panel, click Load teams (读取团队) and choose the team under Place in (放在). You can also use a script. The team ID is the number after `/group/` in the team's address:

```bash
# List the teams you can manage
python <skill-dir>/hoj-bridge/publish_problem.py --list-teams \
    --base https://hoj.example.com --user <account>

# Publish to a team. Do a dry run first, then remove --dry-run
python <skill-dir>/hoj-bridge/publish_problem.py --problem-dir apple --direct --gid 1000 \
    --base https://hoj.example.com --user <account> --dry-run
```

- HOJ puts the team's short name in front of the ID. With the short name `CLASS1`, `T1` appears as `CLASS1T1` on the website. You can use either form when you compare, update, or create a contest later.
- If you choose Private (私有) under Who can see it (谁能看到), ordinary team members cannot see the problem either.
- The same problem can be published both to the whole site and to a team. The workbench records them separately.
- Updating a team problem created by someone else requires the team's owner or an HOJ administrator.
- For team contests, see [Contests](contests.md#hoj-team-contests).

### Publish to a Hydro domain

Each Hydro domain (域) has its own problems, contests, and members. A class or school team usually has one domain. A connection uses the domain in its address, or `system` when the address names none.

To publish to another domain, click Load domains (读取域) in the panel and choose it under Place in (放在). The list holds only the domains that the account has joined and may create problems in. In scripts, use `--domain`. The domain ID is the part after `/d/` in the address:

```bash
# List the other domains you can create problems in
python <skill-dir>/hydro-bridge/publish_problem.py --list-domains \
    --base https://hydro.example.com --user <account>

# Publish to the domain class1. Do a dry run first, then remove --dry-run
python <skill-dir>/hydro-bridge/publish_problem.py --problem-dir apple --domain class1 \
    --base https://hydro.example.com --user <account> --dry-run
```

- The permissions of the domain decide who can see the problem. You can still tick the option to hide it.
- The same problem can be published to several domains. The workbench records them separately and numbers them separately.
- When you create a contest, problems are looked up only in the chosen domain.

## Publish to AlgoGauge

AlgoGauge (算衡) was formerly called SyncOJ, and script options, environment variables, and the token prefix still use `syncoj`. First prepare the AlgoGauge admin site:

1. Create a session (场次). Every problem in AlgoGauge belongs to one;
2. Under Judging (评测), in the Problems (题目) card, open Access tokens (访问令牌) and click Issue (签发). Enter a name, session, and expiry. The token is shown only once.

Access tokens require AlgoGauge 0.7.0 or later. If the server is too old, publishing stops and asks you to upgrade. Importing the package manually also requires this version.

Then, in the panel:

1. Add an AlgoGauge connection in the OJ tab, using the admin port (8000 by default) in the address, and enter the access token, or log in with an administrator account and let the workbench issue one;
2. Publish one problem in the Problems (题目) tab or a whole contest in the Contests (比赛) tab. Click Load sessions (读取场次) and select the target session;
3. Click Dry run (预演), check the problem names, number of tests, and total score, and confirm.

If the session already has a problem with the same name, or is in progress, you must tick a box to confirm each case. Overwriting replaces the existing data and judging settings.

You can also run the script:

```bash
export SYNCOJ_TOKEN='syncoj_...'
python <skill-dir>/syncoj-bridge/publish_problem.py --base http://192.168.1.10:8000 --list-contests
python <skill-dir>/syncoj-bridge/publish_problem.py --base http://192.168.1.10:8000 \
    --contest 3 --problem-dir apple pear --dry-run
```

- A dry run uploads the package, which AlgoGauge only stores temporarily without changing the session.
- Problems published together are either all written or not written at all.
- AlgoGauge uses HTTP by default, so the token is sent in plain text. Use it only on a trusted internal network, and limit the token to one session and a short expiry.
- The statement, samples, and attachments are stored in AlgoGauge with the package, and teachers can download them in the problem's 评测设置 (judging settings). AlgoGauge does not send them to contestants, so distribute them separately.

## Publish to DOMjudge, QDUOJ, or UOJ

You need an account that can manage problems:

| Judge | Account | After publishing |
|---|---|---|
| DOMjudge | Has the admin role | The problem is in the problem list, invisible to teams until it is added to a contest |
| QDUOJ | An administrator who can manage problems. Accounts with two-factor authentication can only use a cookie | Hidden by default |
| UOJ Community Edition | Super administrator | Hidden by default, with an ID assigned by UOJ |

In the panel:

1. Add a connection in the OJ tab with the address of the home page, and log in with a password or paste a login, see [Login methods](panel.md#login-methods);
2. In the Problems (题目) tab, open Publish (发布), select the connection, click Dry run (预演), and confirm.

To change a published problem, see [Update a published problem](#update-a-published-problem). To create a contest, see [Contests](contests.md#create-the-contest).

You can also run the script:

```bash
export DOMJUDGE_PASSWORD='your-password'     # QDUOJ_PASSWORD for QDUOJ, UOJ_PASSWORD for UOJ
python <skill-dir>/oj-bridge/publish_problem.py --oj domjudge \
    --base https://judge.example.com --user <account> --problem-dir apple --dry-run
```

- You can also use the cookie from a browser login, in the variable `DOMJUDGE_COOKIE`, `QDUOJ_COOKIE`, or `UOJ_COOKIE`. You then need no `--user`.
- QDUOJ does not support problems with a checker or subtasks, or interactive problems, and packaging them fails with an error. DOMjudge has no partial scores.
- For support of scores, formulas, and attachments, see the [generator notes](../../skills/algohone/generator/README.md#其他-ojbuild_oj_packagepy) (Chinese).
- After a contest, the results can be read directly, see [Post-contest analysis](contests.md#post-contest-analysis).
- For version differences and what to do after a failure, see the [integration notes](../../skills/algohone/oj-bridge/README.md) (Chinese).

## Retry after a failure

When publishing or updating a problem in the panel fails, the output has a Retry (重试) button. It does the same thing again with the same settings, without another dry run.

- Retrying does not create the problem twice. If the problem is already on the judge, it stops and asks you to compare the online problem.
- The button is missing when a second copy could be created: the judge assigns the ID, and the failure came after the upload started. Check the judge first.
- Creating a contest has no Retry button, because the contest may already exist after a failure, see [Create the contest](contests.md#create-the-contest).
- After a batch, click 重新核对没有发布的 (compare the unpublished ones again), then confirm publishing.
- If the connection is cut while test data is uploaded to HOJ, the upload is repeated once automatically.

## Check after publishing

After publishing to any judge except AlgoGauge, the workbench fetches the problem and compares the statement, time limit, memory limit, scores, and all test data with your local copy, and shows the visibility.
Differences are listed but never fixed automatically. If the comparison does not finish, the problem is still published, and you can click Compare online problem (核对线上题目) later.

The automatic comparison does not replace checking by hand. On the judge's website, confirm that:

- the statement, formulas, and samples display correctly;
- the checker and interactor compile;
- the visibility is what you expect;
- submitting the model solution gets full marks.

## Update a published problem

After changing the statement, settings, or data, you can update the original problem directly on any judge except AlgoGauge. In the panel, under Publish to OJ (发布到 OJ):

1. Problems published from here use the ID they were given. For others, enter the problem ID, or leave it empty to use `pid` from `spec.json`. UOJ always needs an ID;
2. For a problem in an HOJ team or another Hydro domain, choose it under Place in (放在) first, or use `--gid` or `--domain` in the script;
3. Click Compare online problem (核对线上题目). The workbench fetches the online content and lists the differences without changing anything online;
4. Review the differences and click Confirm update (确认更新). The problem is compared once more afterwards.

When you publish in bulk, a problem that was published before and later deleted on the judge is treated as new. It uses its previous ID and is hidden from contestants.

You can also run a script. The scripts have the same name for every judge, and the ID option is `--pid` for Hydro and `--problem-id` for the others.
The scripts for DOMjudge, QDUOJ, and UOJ are in `oj-bridge/` and also need `--oj`:

```bash
# List the differences and print a confirmation code
python <skill-dir>/hydro-bridge/update_problem.py --problem-dir apple \
    --base https://hydro.example.com --user <account>

# Update after confirming
python <skill-dir>/hydro-bridge/update_problem.py --problem-dir apple \
    --base https://hydro.example.com --user <account> --apply --expect <confirmation-code>
```

- The confirmation code stands for the differences you saw. If the online or local content changes afterwards, the update stops and you need to compare again.
- The ID, visibility, submissions, and content set only on the website, such as allowed languages and statements in other languages, stay the same.
- Settings missing locally, such as tags or difficulty, are not compared and not cleared.
- Empty code templates on HOJ are listed as a difference and removed by the update. Templates with content are kept. Problems published by 0.11.2 or earlier have an empty C++ template, and saving them on HOJ's edit page fails because the template cannot be empty.
  If you do not want to update, turn off the C++ code template on the edit page before saving.
- Extra test data online is kept on Hydro by default, and you can tick a box to delete it (`--delete-extra` in the script). The other judges replace the whole data set, so it is always deleted.
- Before updating, the online content to be changed is backed up to `~/.algohone/backups`, which is never cleaned automatically. UOJ offers no data download, so its backups contain no test data.
- If a DOMjudge problem is already in a contest, an update affects the contest immediately. QDUOJ contests use a copy of the problem, which an update does not change. The comparison warns about both.
- The UOJ website only shows the beginning of each data file. When publishing or updating, the workbench writes a digest of the data, `algohone_sha256`, to `problem.conf` to detect changes in larger files.
  Problems never published or updated by version 0.7.0 or later have no digest, and the comparison tells you how many files were compared only at the beginning.
- Existing submissions are not rejudged automatically. Rejudge them on the judge if needed.
- If the problem is being used in a contest, you get a warning, because the update affects the contest immediately.

> If a problem with a `sample/` directory was published to Hydro with version 0.5.1 or earlier, its samples overwrote the tests with the same names, usually tests 1 and 2.
> Compare these problems with the online version and update them. Hydro versions before 5 also ignore the option to hide a problem when publishing, so check the visibility on the website.

## Manage contests and teams

| Judge | Script | Notes |
|---|---|---|
| Hydro | `hydro-bridge/manage_contest.py` | Add contestants, manage teams, and create contests with more options, see [Hydro integration](../../skills/algohone/hydro-bridge/README.md) (Chinese) |
| HOJ | `hoj-bridge/manage_hoj.py` | Problems, contests, trainings, users, teams, announcements, tags, and rejudging, see [HOJ integration](../../skills/algohone/hoj-bridge/README.md) (Chinese) |

Add `--help` to see the subcommands.
