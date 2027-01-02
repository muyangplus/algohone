#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""用真实的系统密码保管服务测试 password_vault.py：按早期版本的写法存入，再取出并删除。

会在当前用户的钥匙串或密钥环中临时写入两个测试密码，结束时删除。CI 在 Windows、macOS 与 Linux 上运行。
"""

import base64
import json
import os
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "skills" / "algohone" / "generator" / "password_vault.py"
sys.path.insert(0, str(SCRIPT.parent))
import password_vault  # noqa: E402

PASSWORDS = ["p\"a'ss $w\\ord %PATH% `x`", "密码 é " + "长" * 60]


def seed(name, value):
    """早期版本的保存方法。返回写进记录文件的内容，只有 Windows 有密文。"""
    encoded = base64.b64encode(value.encode("utf-8")).decode("ascii")
    service = password_vault.SERVICE
    if sys.platform == "win32":
        return password_vault.Dpapi()._call("CryptProtectData", name, encoded.encode("ascii"))
    if sys.platform == "darwin":
        command = "add-generic-password -U -s %s -a %s -w %s\n" % (service, name, encoded)
        subprocess.run(["security", "-i"], input=command, text=True, check=True, timeout=60)
    else:
        subprocess.run(["secret-tool", "store", "--label=AlgoHone", "service", service, "account", name], input=encoded, text=True, check=True, timeout=60)
    return ""


def main():
    with tempfile.TemporaryDirectory() as folder:
        record = Path(folder) / "中文 目录" / "passwords.json"
        record.parent.mkdir()
        names = ["AHO_TEST_" + uuid.uuid4().hex.upper() for _ in PASSWORDS]

        def act(action, name):
            return subprocess.run([sys.executable, str(SCRIPT), action, name, "--file", str(record)],
                                  env={**os.environ, "PYTHONIOENCODING": "utf-8"}, capture_output=True, text=True, encoding="utf-8")

        def read(name):
            done = act("get", name)
            assert done.returncode == 0, done.stderr
            return json.loads(done.stdout.split("[password] ", 1)[1])

        removed = []
        try:
            record.write_text(json.dumps({name: seed(name, value) for name, value in zip(names, PASSWORDS)}), encoding="utf-8")
            assert [read(name) for name in names] == PASSWORDS
        finally:
            removed = [act("delete", name) for name in names]
        assert all(done.returncode == 0 for done in removed), [done.stderr for done in removed]
        assert json.loads(record.read_text(encoding="utf-8")) == {}
        assert act("get", names[1]).returncode != 0
    print("[ok] 系统保管的密码可以取出并删除（%s）" % sys.platform)


if __name__ == "__main__":
    main()
