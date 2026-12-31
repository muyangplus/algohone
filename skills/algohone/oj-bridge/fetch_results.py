#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
fetch_results.py —— 从 DOMjudge、QDUOJ 或 UOJ 社区版取回一场比赛的成绩与逐点结果，供 generator/analyze_contest.py 分析。

用法:
    export QDUOJ_PASSWORD='你的密码'          # DOMjudge 用 DOMJUDGE_PASSWORD，UOJ 用 UOJ_PASSWORD
    python fetch_results.py --oj qduoj --base https://oj.example.com --user admin \\
        --contest https://oj.example.com/contest/12 --out results.json

提示:
    - 密码只用环境变量提供。也可以改用网页登录后的 Cookie，见 publish_problem.py。
    - 只读取，不修改 OJ 上的内容。输出文件不包含选手的代码；加 --names 才写出用户名。
    - QDUOJ 与 UOJ 每人每题一次请求。--no-cases 只读每题得分。
    - DOMjudge 默认遇到第一个错误就停止评测，之后的测试点记为没有运行。
    - DOMjudge 的队伍只有一个账号时，用户名取这个账号，否则取队伍的标识。
    - UOJ 要在公布成绩之后读取。编译失败的提交不在它的榜单上，按没有提交计算。
"""

import argparse
import json
import sys

from oj_session import OjError
from publish_problem import add_account_arguments, connect

PROGRESS_EVERY = 20


def fetch(args):
    print("[step 1/3] 登录", flush=True)
    oj = connect(args)
    print("[step 2/3] 读取榜单", flush=True)
    board = oj.board(args.contest, not args.no_cases)
    count = len(board.problems)
    contestants, wanted, missing = [], [], [0] * count
    for row in board.rows:
        contestant = {"scores": row["scores"], "cases": [None] * count}
        if args.names:
            contestant.update(account=row["account"], name=row["name"])
        contestants.append(contestant)
        for at, (score, judged) in enumerate(zip(row["scores"], row["judged"])):
            if judged is not None:
                wanted.append((contestant, at, judged))
            elif score not in (None, "unknown"):
                missing[at] += 1

    seen = [set() for _ in range(count)]
    for done, (contestant, at, judged) in enumerate([] if args.no_cases else wanted):
        if done % PROGRESS_EVERY == 0:
            print("[step 3/3] 读取逐点结果 %d/%d" % (done, len(wanted)), flush=True)
        result = board.cases(judged)
        missing[at] += result is None
        seen[at].update(result or ())
        contestant["cases"][at] = result and {"%d-%d" % key: value for key, value in result.items()}
    warnings = list(board.warnings)
    for at, problem in enumerate(board.problems):
        names = board.names[at]
        # 有人运行过才列出，否则没有可以统计的内容
        keys = sorted(seen[at] | set(names)) if seen[at] else []
        grouped = len({group for group, _ in keys}) > 1
        problem["cases"] = [{"id": "%d-%d" % key, "name": names.get(key) or str(key[1]), **({"group": str(key[0])} if grouped else {})} for key in keys]
        if missing[at] and not args.no_cases:
            warnings.append("%s 有 %d 份提交没有逐点结果，没有计入测试点通过率" % (problem["label"], missing[at]))
    return {"title": board.title, "date": board.date, "problems": board.problems, "contestants": contestants, "warnings": warnings}


def main():
    ap = argparse.ArgumentParser(description="从 DOMjudge、QDUOJ 或 UOJ 取回比赛成绩与逐点结果")
    add_account_arguments(ap)
    ap.add_argument("--contest", required=True, help="比赛网址或 id")
    ap.add_argument("--no-cases", action="store_true", help="只读每题得分，不读逐点结果")
    ap.add_argument("--names", action="store_true", help="同时写出每个人的用户名")
    ap.add_argument("--out", required=True, help="输出的 JSON 文件")
    args = ap.parse_args()
    try:
        results = fetch(args)
    except OjError as err:
        sys.exit("[error] %s" % err)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False)
    print("[ok] 已取回 %d 人、%d 道题的成绩" % (len(results["contestants"]), len(results["problems"])))


if __name__ == "__main__":
    main()
