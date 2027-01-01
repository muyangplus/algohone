#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
publish_contest.py —— 在 Hydro 上创建比赛，并加入已经发布的题目。

用法:
    python publish_contest.py --base https://hydro.example.com --user root \
        --title "OI 模拟赛" --start 2026-03-01T08:30 --duration 3.5 --rule oi --pids T1 T2 T3

流程（接口来自 Hydro 源码 handler/contest.ts）:
    1. 核对参数
    2. 登录，确认有权创建比赛
    3. 按编号查找全部题目，有一道不存在就停止，不创建比赛
    4. 创建比赛，再读取一次，确认题目都已加入

提示:
    - 凭据用环境变量 HYDRO_PASSWORD 或 HYDRO_COOKIE 提供，不要写在命令行里。
    - --dry-run 只打印计划，不发请求，也不需要凭据。
    - 开始时间按 Hydro 账号设置的时区理解。
    - 比赛创建后，有权限的用户可以在比赛列表中看到标题与时间。
    - --assign 让比赛只对域内的这些用户组开放，其他学生看不到。比赛的创建者、维护者与能查看隐藏比赛的人不受限制。
"""

import argparse
import json
import re
import sys
from datetime import datetime

from hydro_api import HydroError, locate
from publish_problem import client

RULES = {"oi": "OI", "ioi": "IOI", "acm": "ACM/ICPC", "strictioi": "严格 IOI", "ledo": "乐多"}


def check_groups(oj, names):
    """用户组写错时 Hydro 照样创建比赛，却没有学生能看到，所以在创建之前核对。"""
    try:
        groups = [group["name"] for group in oj.list_groups()]
    except HydroError as e:
        if e.status != 403:
            raise
        print("[warn] 当前账号不能查看用户组列表，没有核对用户组名称，创建后请用学生账号确认能看到比赛")
        return
    missing = [name for name in names if name not in groups]
    if missing:
        raise HydroError(f"域 {oj.domain} 中没有这些用户组，未创建比赛: {'、'.join(missing)}。已有的用户组: {'、'.join(groups) or '无'}")


def publish(args, start):
    print("[step 1/4] 核对参数")
    print(f"[plan] 比赛: {args.title}  赛制={RULES[args.rule]}  时长={args.duration:g} 小时")
    print(f"[plan] 开始: {start:%Y-%m-%d %H:%M}（Hydro 账号设置的时区）")
    print(f"[plan] 题目: {'、'.join(args.pids)}")
    print(f"[plan] 开放给: {'用户组 ' + '、'.join(args.assign) if args.assign else '域内所有人'}")
    print(f"[plan] 说明: {args.content or args.title}")
    print("[plan] 目标: %s  域 %s" % locate(args.base, args.domain))
    if args.dry_run:
        print("[dry-run] 未发送任何请求")
        return

    print("[step 2/4] 登录")
    oj = client(args)
    oj.check_access("contest/create")
    if args.assign:
        check_groups(oj, args.assign)

    print("[step 3/4] 查找题目")
    doc_ids = oj.resolve_doc_ids(args.pids)

    print("[step 4/4] 创建比赛")
    tid = oj.create_contest(args.title, f"{start:%Y-%m-%d}", f"{start:%H:%M}", args.duration,
                            content=args.content, rule=args.rule, pids=doc_ids, assign=args.assign)
    url = f"{oj.base}/d/{oj.domain}/contest/{tid}"
    try:
        contest = oj.get_contest(tid)
    except HydroError as e:
        sys.exit(f"[error] 比赛已创建，但读取结果失败，请到网页核对: {url}（{e}）")
    added = contest.get("pids")
    # Hydro 会静默丢弃它不认识的题目编号
    if added is not None and list(added) != doc_ids:
        sys.exit(f"[error] 比赛已创建，但题目与预期不一致，请到网页核对: {url}")
    if args.assign and sorted(contest.get("assign") or []) != sorted(args.assign):
        sys.exit(f"[error] 比赛已创建，但没有限定用户组，域内所有人都能看到，请立即到网页处理: {url}")
    print("[contest] " + json.dumps({"id": str(tid), "url": url}))
    print(f"[ok] 已创建比赛: {url}")
    print("[next] 请到网页核对时间、题目顺序与参赛权限")


def group_names(text):
    return list(dict.fromkeys(name.strip() for name in re.split("[,，]", text) if name.strip()))


def main():
    ap = argparse.ArgumentParser(description="在 Hydro 上创建比赛并加入题目")
    ap.add_argument("--base", required=True, help="Hydro 实例地址，如 https://hydro.example.com")
    ap.add_argument("--user", default=None)
    ap.add_argument("--password", default=None, help="建议改用环境变量 HYDRO_PASSWORD")
    ap.add_argument("--cookie", default=None, help="建议改用环境变量 HYDRO_COOKIE")
    ap.add_argument("--domain", default=None, help="域 ID，即网址 /d/ 后面的部分；默认为 --base 中的域或 system")
    ap.add_argument("--title", required=True)
    ap.add_argument("--start", required=True, help="开始时间 YYYY-MM-DDTHH:MM")
    ap.add_argument("--duration", type=float, required=True, help="时长（小时）")
    ap.add_argument("--rule", default="oi", choices=sorted(RULES))
    ap.add_argument("--pids", nargs="+", required=True, help="题目编号，按出场顺序")
    ap.add_argument("--assign", type=group_names, default=[], help="只对这些用户组开放，用逗号分隔；默认对域内所有人开放")
    ap.add_argument("--content", default="", help="比赛说明，默认用标题")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d", args.start):
        ap.error("--start 格式应为 YYYY-MM-DDTHH:MM")
    if args.duration <= 0:
        ap.error("--duration 必须大于 0")
    if len(args.title) > 64:
        ap.error("Hydro 的比赛标题最多 64 个字符")
    try:
        start = datetime.strptime(args.start, "%Y-%m-%dT%H:%M")
    except ValueError:
        ap.error(f"开始时间无效: {args.start}")
    try:
        publish(args, start)
    except HydroError as e:
        sys.exit(f"[error] {e}")


if __name__ == "__main__":
    main()
