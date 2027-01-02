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


def run(script, *args, temp=None):
    """像用户那样直接运行脚本并把输出存成文件，返回 (退出码, 输出)。temp 是另外指定的临时目录。"""
    env = {k: v for k, v in os.environ.items() if k not in ("PYTHONIOENCODING", "PYTHONUTF8")}
    env["AHO_IGNORE_BUSY"] = "1"     # 其他检查可能同时运行，不让机器正忙影响结论
    if os.name != "nt":     # Windows 以外的系统默认就是 UTF-8，换成写不出中文的编码才能发现问题
        env.update(LC_ALL="C", PYTHONUTF8="0", PYTHONCOERCECLOCALE="0")
    if temp:     # Java 在 C 编码下打不开中文路径，这是系统设置的问题，不在检查范围内
        env.update(TMPDIR=str(temp), TEMP=str(temp), TMP=str(temp), LC_ALL="C.UTF-8")
    with tempfile.TemporaryFile() as out:
        done = subprocess.run([sys.executable, str(script), *map(str, args)], stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, env=env)
        out.seek(0)
        return done.returncode, out.read().decode("utf-8")


CHECKER = """#include "testlib.h"
int main(int argc, char* argv[]) {
    registerTestlibCmd(argc, argv);
    int a = inf.readInt(), b = inf.readInt(), jury = ans.readInt(), user = ouf.readInt();
    if (jury != a + b) quitf(_fail, "wrong answer file");
    if (user != jury) quitf(_wa, "expected %d, found %d", jury, user);
    quitf(_ok, "%d", user);
}
"""
INTERACTOR = """#include "testlib.h"
#include <csignal>
int main(int argc, char* argv[]) {
#ifndef _WIN32
    signal(SIGPIPE, SIG_IGN);
#endif
    registerInteraction(argc, argv);
    int a = inf.readInt(), b = inf.readInt(), jury = ans.readInt();
    printf("%d %d\\n", a, b);
    fflush(stdout);
    int user = ouf.readInt();
    tout << user << std::endl;
    if (user != jury) quitf(_wa, "expected %d, found %d", jury, user);
    quitf(_ok, "%d", user);
}
"""
VALIDATOR = """#include "testlib.h"
int main(int argc, char* argv[]) {
    registerValidation(argc, argv);
    inf.readInt(1, 100, "a"); inf.readSpace(); inf.readInt(1, 100, "b"); inf.readEoln(); inf.readEof();
}
"""
GENERATOR = """#include <cstdio>
#include <string>
int main(int, char* argv[]) {
    for (int i = 1; i <= 2; i++) {
        FILE* f = fopen((std::string(argv[1]) + "/" + std::to_string(i) + ".in").c_str(), "w");
        if (!f) return 1;
        fprintf(f, "%d %d\\n", i, i == 1 ? 1 : 100);
        fclose(f);
    }
}
"""
SMALL = """#include <cstdio>
#include <cstdlib>
int main(int, char* argv[]) { int seed = atoi(argv[1]); printf("%d %d\\n", seed % 9 + 1, seed % 7 + 1); }
"""
SUM = "#include <stdio.h>\nint main() { int a, b; scanf(\"%%d%%d\", &a, &b); printf(\"%%d\\n\", a + b%s); fflush(stdout); return 0; }\n"
JAVA = """import java.util.Scanner;
public class Main {
    public static void main(String[] args) { Scanner in = new Scanner(System.in); System.out.println(in.nextInt() + in.nextInt()); }
}
"""


class SmallProblem:
    """在 parent 目录中写一道求和题，用 temp 作临时目录运行脚本。"""

    parent, temp = "problems", "temp"

    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        (self.root / self.temp).mkdir()

    def problem(self, judge, **files):
        pdir = self.root / self.parent / "sum"
        for name, text in {"std/std.cpp": SUM % "", "brute.cpp": SUM % "", "wrong_one.cpp": SUM % " + 1", "validator.cpp": VALIDATOR,
                           "generator/gen.cpp": GENERATOR, "generator/gen_small.cpp": SMALL,
                           "data/1.in": "1 1\n", "data/1.out": "2\n", "data/2.in": "2 100\n", "data/2.out": "102\n", **files}.items():
            path = pdir / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text.encode("utf-8"))
        (pdir / "spec.json").write_text(json.dumps({"title": "加法", "time": "2000ms", "memory": "256m", "judge": judge}), encoding="utf-8")
        return pdir

    def check(self, expected, script, *args, code=0):
        with self.subTest(script=script, args=args[1:]):
            actual, output = run(GEN / script, *args, temp=self.root / self.temp)
            self.assertEqual(actual, code, output)
            self.assertIn(expected, output)


class ChineseFolder(SmallProblem):
    """题目放在中文目录里，或者临时目录含有中文（Windows 的用户名是中文）时，结论不变。"""

    parent = "我的 题库"

    def test_checker(self):
        pdir = self.problem({"spj": True, "checker": "checker.cpp"}, **{"checker/checker.cpp": CHECKER})
        self.check("[result] 100/100", "local_judge.py", pdir)
        self.check("expected 2, found 3", "local_judge.py", pdir, "--source", "wrong_one.cpp")
        self.check("[ok]", "validate_spj.py", "--problem", pdir)
        self.check("[result]", "verify_solutions.py", pdir)

    def test_validator_generator_and_stress(self):
        pdir = self.problem({"spj": True, "checker": "checker.cpp"}, **{"checker/checker.cpp": CHECKER})
        self.check("[result] 2/2 个输入合法", "validate_data.py", pdir)
        self.check("最大值已取到", "validate_data.py", pdir)
        self.check("不变 2 组", "make_data.py", pdir)
        self.check("没有找到反例", "stress_test.py", pdir, "--rounds", 20)
        self.check("expected", "stress_test.py", pdir, "--source", "wrong_one.cpp", "--rounds", 20, code=1)

    def test_broken_checker_is_reported(self):
        for body, expected in (('quitf(_fail, "bad data");', "退出码 3"), ("int* p = nullptr; *(volatile int*)p = 1;", "崩溃")):
            pdir = self.problem({"spj": True, "checker": "checker.cpp"}, **{
                "checker/checker.cpp": '#include "testlib.h"\nint main(int argc, char* argv[]) { registerTestlibCmd(argc, argv); %s }\n' % body})
            self.check("1.in: SE", "local_judge.py", pdir, code=1)
            self.check(expected, "local_judge.py", pdir, code=1)
            self.check("SE 2 个", "verify_solutions.py", pdir, code=1)
            self.check(expected, "stress_test.py", pdir, "--rounds", 20, code=1)

    def test_interactor(self):
        pdir = self.problem({"type": "interactive", "spj": True, "interactor": "interactor.cpp"}, **{"checker/interactor.cpp": INTERACTOR})
        self.check("[result] 100/100", "local_judge.py", pdir)
        self.check("expected 2, found 3", "local_judge.py", pdir, "--source", "wrong_one.cpp")
        self.check("立即退出时正常判错", "validate_spj.py", "--problem", pdir)

    def test_grader(self):
        pdir = self.problem({"type": "grader", "grader": "grader.cpp"}, **{
            "data/grader.cpp": '#include "sum.h"\n#include <cstdio>\nint main() { int a, b; scanf("%d%d", &a, &b); printf("%d\\n", sum(a, b)); }\n',
            "data/sum.h": "int sum(int a, int b);\n", "std/std.cpp": '#include "sum.h"\nint sum(int a, int b) { return a + b; }\n'})
        self.check("[result] 100/100", "local_judge.py", pdir)

    def test_packages_and_speed(self):
        pdir = self.problem({"spj": True, "checker": "checker.cpp"}, **{
            "checker/checker.cpp": CHECKER, "problem.md": "## 题目描述\n\n求和。\n", "sample/1.in": "1 1\n", "sample/1.out": "2\n"})
        out = pdir.parent / "成品"
        out.mkdir()
        self.check("", "build_package.py", pdir, "--out", out / "sum.zip")
        self.check("", "verify_package.py", out / "sum.zip")
        self.check("已编译 sum 的 checker", "export_lemon.py", "--contest", "test", "--problems", pdir, "--out", out)
        self.check("", "speed_check.py")
        actual, output = run(SKILL / "tools" / "doctor.py", "--json", temp=self.root / self.temp)
        status = {check["name"]: check["status"] for check in json.loads(output)["checks"]}
        self.assertEqual((status["g++"], status["testlib"]), ("ok", "ok"), output)

    def test_other_languages(self):
        pdir = self.problem({}, **{"std/std.c": SUM % "", "std/std.java": JAVA, "std/std.py": "print(sum(map(int, input().split())))\n",
                                   "std/std.kt": "fun main() { println(readln().split(\" \").sumOf { it.toInt() }) }\n"})
        for tool, name in (("gcc", "std.c"), ("python", "std.py"), ("javac", "std.java"), ("kotlinc", "std.kt")):
            if tool == "python" or shutil.which(tool):
                self.check("[result] 100/100", "local_judge.py", pdir, "--source", "std/" + name, "--time", 20000)


class ChineseProblemFolderTest(ChineseFolder, unittest.TestCase):
    pass


class InteractiveOrderTest(SmallProblem, unittest.TestCase):
    """选手程序与 interactor 都出错时，先发生的先判。"""

    # interactor 怎样给出结论
    ENDS = {"读到文件尾后判错": "ouf.readInt();", "读到文件尾后崩溃": "while (getchar() != EOF); *(volatile int*)0 = 1;",
            "读到文件尾后报告题目有错": 'while (getchar() != EOF); quitf(_fail, "bad");', "先判错": 'quitf(_wa, "no");', "先报告题目有错": 'quitf(_fail, "bad");'}

    def test_first_problem_wins(self):
        late = {"return 1;": "RE", "*(volatile int*)0 = 1;": "RE"}
        for label, body in self.ENDS.items():
            first = {"先判错": "WA", "先报告题目有错": "SE"}.get(label)
            with self.subTest(label):
                interactor = INTERACTOR[:INTERACTOR.index("    registerInteraction")] + "    registerInteraction(argc, argv);\n    " + body + ' quitf(_ok, "ok");\n}\n'
                pdir = self.problem({"type": "interactive", "spj": True, "interactor": "interactor.cpp"}, **{"checker/interactor.cpp": interactor})
                # interactor 先结束时，选手程序读到文件尾才出错。
                for end, verdict in ({"while (getchar() != EOF); " + end: first for end in late} if first else late).items():
                    (pdir / "wrong_end.cpp").write_text("#include <cstdio>\nint main() { %s }\n" % end, encoding="utf-8")
                    self.check("1.in: " + verdict, "local_judge.py", pdir, "--source", "wrong_end.cpp", code=1 if verdict == "SE" else 0)


class ChineseTempFolderTest(ChineseFolder, unittest.TestCase):
    parent, temp = "problems", "用户 张三"


class ChineseFoldersTest(ChineseFolder, unittest.TestCase):
    parent, temp = "题库", "临时"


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
