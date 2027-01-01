#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
run_once.py —— 用一份输入运行题目中的一份程序，输出写到文件或显示出来。用来生成样例答案或查看一组数据的结果。

用法:
    python run_once.py <题目目录> --input sample/1.in [--source std/std.cpp] [--output sample/1.out]

路径都相对题目目录，--source 默认为标程。编译选项、时限与内存取自 spec.json，时限放宽到 10 倍，只用来防止死循环。
读写文件的题也照常运行。交互题与函数交互题不能这样运行，用 local_judge.py。
"""

import argparse
import os
import shutil
import subprocess
import sys
import tempfile

from local_judge import Limits, build_program, load_spec, read_tail, run_program
from solutions import main_std
from spec_support import DEFAULT_MEMORY, parse_memory_mb, parse_time_ms, resolve_compile, resolve_io, resolve_judge

SHOWN = 4000
RELAX = 10


def inside(pdir, name, label):
    path = os.path.normpath(os.path.join(pdir, name))
    if os.path.isabs(name) or os.path.relpath(path, pdir).split(os.sep)[0] == "..":
        sys.exit("%s应当在题目目录中: %s" % (label, name))
    return path


def main():
    ap = argparse.ArgumentParser(description="用一份输入运行题目中的一份程序")
    ap.add_argument("problem_dir")
    ap.add_argument("--input", required=True, help="输入文件，相对题目目录")
    ap.add_argument("--source", help="源码，相对题目目录，默认为标程")
    ap.add_argument("--output", help="把输出写到这个文件，相对题目目录；不写时显示出来")
    args = ap.parse_args()

    pdir = os.path.normpath(args.problem_dir)
    spec = load_spec(pdir)
    judge = resolve_judge(spec)
    if judge["interactor"] or judge["type"] != "default":
        sys.exit("交互题、函数交互题与提交答案题不能这样运行，请用 local_judge.py")
    source = inside(pdir, args.source or main_std(pdir) or "std/std.cpp", "源码")
    given = inside(pdir, args.input, "输入文件")
    target = inside(pdir, args.output, "输出文件") if args.output else None
    for path in (source, given):
        if not os.path.isfile(path):
            sys.exit("文件不存在: %s" % path)
    memory = parse_memory_mb(spec.get("memory", DEFAULT_MEMORY))
    mode, read_name, write_name = resolve_io(spec)
    with tempfile.TemporaryDirectory(prefix="aho-run-", ignore_cleanup_errors=True) as tmp:
        program, error = build_program(source, tmp, "program", resolve_compile(spec).flags, memory)
        if program is None:
            print(error)
            sys.exit("编译失败")
        folder = os.path.join(tmp, "work")
        os.mkdir(folder)
        shown, errors = os.path.join(tmp, "stdout"), os.path.join(tmp, "stderr")
        if mode == "file":
            shutil.copyfile(given, os.path.join(folder, read_name))
        try:
            code, elapsed, _ = run_program(program, Limits(parse_time_ms(spec.get("time", "1000ms")) * RELAX, memory, tmp),
                                           os.devnull if mode == "file" else given, shown, errors, folder)
        except subprocess.TimeoutExpired:
            sys.exit("运行超过时限的 %d 倍，已停止" % RELAX)
        if code != 0:
            print(read_tail(errors, SHOWN))
            sys.exit("运行时错误，退出码 %s" % code)
        result = os.path.join(folder, write_name) if mode == "file" else shown
        if not os.path.isfile(result):
            sys.exit("程序没有写出 %s" % write_name)
        if target:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            shutil.copyfile(result, target)
        with open(result, encoding="utf-8", errors="replace") as f:
            text = f.read(SHOWN + 1)
        print(text[:SHOWN] + ("\n…" if len(text) > SHOWN else ""))
        print("[result] 用时 %.0fms%s" % (elapsed, "，输出已写入 %s" % args.output if target else ""))


if __name__ == "__main__":
    main()
