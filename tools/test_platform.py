#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
test_platform.py —— 检查换操作系统后容易出错的地方：换行、输出编码与工具链（仅 Python 标准库，需要 g++）。

用法：
    python tools/test_platform.py

CI 在 Linux 与 Windows 上各运行一遍。数据总是使用 Linux 换行，脚本的输出总是 UTF-8。
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent / "skills" / "algohone"
GEN = SKILL / "generator"
DEMO = SKILL / "examples" / "demo"
# 由其他脚本启动，自己没有文字输出；run_limited.py 还不能在 Windows 上导入。
INTERNAL = {"python_host.py", "run_limited.py"}


def run(script, *args):
    """像用户那样直接运行脚本并把输出存成文件，返回 (退出码, 输出)。"""
    env = {k: v for k, v in os.environ.items() if k not in ("PYTHONIOENCODING", "PYTHONUTF8")}
    env["AHO_IGNORE_BUSY"] = "1"     # 其他检查可能同时运行，不让机器正忙影响结论
    if os.name != "nt":     # Windows 以外的系统默认就是 UTF-8，换成写不出中文的编码才能发现问题
        env.update(LC_ALL="C", PYTHONUTF8="0", PYTHONCOERCECLOCALE="0")
    with tempfile.TemporaryFile() as out:
        done = subprocess.run([sys.executable, str(script), *map(str, args)], stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, env=env)
        out.seek(0)
        return done.returncode, out.read().decode("utf-8")


class PlatformTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.demo = Path(folder.name) / "demo"
        shutil.copytree(DEMO, self.demo)

    def tool(self, name, *args, code=0):
        actual, output = run(GEN / name, *args)
        self.assertEqual(actual, code, output)
        return output

    def test_scripts_print_utf8_into_files(self):
        scripts = [path for path in SKILL.rglob("*.py") if "reference" not in path.parts and "examples" not in path.parts
                   and path.name not in INTERNAL and "__main__" in path.read_text(encoding="utf-8")]
        self.assertGreater(len(scripts), 40)
        with ThreadPoolExecutor() as pool:
            for path, (_, output) in zip(scripts, pool.map(lambda path: run(path, "--help"), scripts)):
                with self.subTest(path.name):
                    self.assertNotRegex(output, "UnicodeEncodeError|ImportError|ModuleNotFoundError")

    def test_doctor_accepts_the_toolchain(self):
        _, output = run(SKILL / "tools" / "doctor.py", "--json")
        checks = {check["name"]: check for check in json.loads(output)["checks"]}
        self.assertEqual(checks["testlib"]["status"], "ok", checks["testlib"])

    def test_validator_wants_linux_newlines(self):
        self.assertIn("27/27 个输入合法", self.tool("validate_data.py", self.demo))
        path = self.demo / "data" / "1.in"
        path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
        output = self.tool("validate_data.py", self.demo, code=1)
        self.assertIn("26/27 个输入合法", output)
        self.assertIn("请改为 Linux 换行", output)

    def test_made_data_is_the_same_everywhere(self):
        before = {path.name: path.read_bytes() for path in (self.demo / "data").iterdir()}
        self.assertIn("变化 0 组", self.tool("make_data.py", self.demo))
        self.assertEqual(before, {path.name: path.read_bytes() for path in (self.demo / "data").iterdir()})
        # 写到标准输出的生成器，在 Windows 上会写出 Windows 换行。
        spec = json.loads((self.demo / "spec.json").read_text(encoding="utf-8"))
        (self.demo / "spec.json").write_text(json.dumps({**spec, "cases": [], "generator": [
            {"run": "generator/gen_small.py 7", "input": "1.in"}]}), encoding="utf-8")
        shutil.rmtree(self.demo / "data")
        self.tool("make_data.py", self.demo)
        for name in ("1.in", "1.out"):
            self.assertNotIn(b"\r", (self.demo / "data" / name).read_bytes(), name)

    def test_stress_data_passes_the_validator(self):
        self.assertIn("[result]", self.tool("stress_test.py", self.demo, "--rounds", 50))
        self.tool("stress_test.py", self.demo, "--source", "wrong_int.cpp", "--rounds", 300, code=1)
        found = [path for path in (self.demo / "stress").iterdir() if path.suffix in (".in", ".ans", ".out")]
        self.assertEqual(len(found), 3)
        for path in found:
            self.assertNotIn(b"\r", path.read_bytes(), path.name)

    def test_endless_output_is_stopped_at_once(self):
        source = self.demo / "flood.cpp"
        source.write_text('#include <cstdio>\nstatic char b[1 << 16];\nint main() { for (;;) fwrite(b, 1, sizeof b, stdout); }\n', encoding="utf-8")
        for name in sorted(path.stem for path in (self.demo / "data").glob("*.in"))[2:]:
            for suffix in (".in", ".out"):
                (self.demo / "data" / (name + suffix)).unlink()
        spec = json.loads((self.demo / "spec.json").read_text(encoding="utf-8"))
        (self.demo / "spec.json").write_text(json.dumps({**spec, "cases": [], "subtasks": []}), encoding="utf-8")
        _, output = run(GEN / "local_judge.py", self.demo, "--source", "flood.cpp", "--time", 20000)
        self.assertEqual(output.count(": OLE"), 2, output)

    def test_verify_and_build_the_demo(self):
        self.assertIn("[result]", self.tool("verify_solutions.py", self.demo))
        package = self.demo.parent / "demo.zip"
        self.tool("build_package.py", self.demo, "--out", package)
        self.tool("verify_package.py", package)


if __name__ == "__main__":
    unittest.main()
