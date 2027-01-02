#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
password_vault.py —— 取出并删除以前交给操作系统保管的 OJ 密码与 API 密钥（纯标准库），由面板调用。

早期版本把它们存在 Windows 的 DPAPI 密文、macOS 登录钥匙串或 Linux 的 GNOME 钥匙串中。现在由面板自己加密保存，
这里只用来转移，不再写入新的内容。--file 是当时的记录文件 passwords.json。

用法：
    python password_vault.py get|delete <名称> --file <记录文件>
"""

import argparse
import base64
import json
import os
import subprocess
import sys
import tempfile

import utf8_output  # noqa: F401  输出固定为 UTF-8

SERVICE = "algohone"
TIMEOUT = 60  # 系统可能弹窗请用户解锁


class VaultError(RuntimeError):
    """系统没有取出或删除密码。"""


def run(args):
    try:
        done = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=TIMEOUT)
    except FileNotFoundError:
        raise VaultError("这台电脑没有 %s" % args[0]) from None
    except subprocess.TimeoutExpired:
        raise VaultError("等待系统解锁超时") from None
    return done.returncode, done.stdout.strip(), done.stderr.strip()


class Keychain:
    """macOS 登录钥匙串。"""

    def get(self, name, _):
        code, out, err = run(["security", "find-generic-password", "-s", SERVICE, "-a", name, "-w"])
        if code:
            raise VaultError(err or "钥匙串里没有这个密码")
        return out

    def delete(self, name):
        code, _, err = run(["security", "delete-generic-password", "-s", SERVICE, "-a", name])
        if code not in (0, 44):  # 44：本来就没有
            raise VaultError(err or "钥匙串没有删除，错误码 %d" % code)


class SecretService:
    """Linux 的 GNOME 钥匙串。"""

    def get(self, name, _):
        code, out, err = run(["secret-tool", "lookup", "service", SERVICE, "account", name])
        if code or not out:
            raise VaultError(err or ("钥匙串没有解锁" if self._holds(name) else "钥匙串里没有这个密码"))
        return out

    @staticmethod
    def _holds(name):
        """是否还存着这个名称。钥匙串锁定时 clear 与 lookup 都不说明原因，search 仍会列出条目。"""
        code, out, err = run(["secret-tool", "search", "--all", "service", SERVICE, "account", name])
        if code and not out:
            raise VaultError(err or "钥匙串没有回应")
        return bool(out)

    def delete(self, name):
        _, _, err = run(["secret-tool", "clear", "service", SERVICE, "account", name])
        if self._holds(name):
            raise VaultError(err or "密码还在钥匙串里，可能是钥匙串没有解锁。解锁后请再试一次")


class Dpapi:
    """Windows 的数据保护接口。名称作为附加熵，密文不能换到另一个连接上使用。"""

    def get(self, name, sealed):
        return base64.b64decode(self._call("CryptUnprotectData", name, base64.b64decode(sealed))).decode("ascii")

    def delete(self, name):
        pass

    @staticmethod
    def _call(function, name, data):
        import ctypes
        from ctypes import wintypes

        class Blob(ctypes.Structure):
            _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_char))]

        def blob(content):
            return Blob(len(content), ctypes.cast(ctypes.create_string_buffer(content, len(content)), ctypes.POINTER(ctypes.c_char)))

        call = getattr(ctypes.WinDLL("crypt32", use_last_error=True), function)
        call.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        call.restype = wintypes.BOOL
        source, entropy, result = blob(data), blob(name.encode("utf-8")), Blob()
        if not call(ctypes.byref(source), None, ctypes.byref(entropy), None, None, 1, ctypes.byref(result)):  # 1：不弹窗
            raise VaultError("Windows 拒绝了请求，错误码 %d" % ctypes.get_last_error())
        try:
            return base64.b64encode(ctypes.string_at(result.data, result.size)).decode("ascii")
        finally:
            free = ctypes.WinDLL("kernel32").LocalFree
            free.argtypes = [ctypes.c_void_p]
            free(result.data)


def system_vault():
    return Dpapi() if sys.platform == "win32" else Keychain() if sys.platform == "darwin" else SecretService()


def read_records(path):
    try:
        with open(path, encoding="utf-8") as f:
            records = json.load(f)
    except (FileNotFoundError, ValueError):
        return {}
    return records if isinstance(records, dict) else {}


def write_records(path, records):
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=folder, prefix="passwords-")  # 只有本人能读
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2)
        os.replace(temp, path)
    except BaseException:
        os.unlink(temp)
        raise


def main():
    ap = argparse.ArgumentParser(description="取出并删除以前交给操作系统保管的密码")
    ap.add_argument("action", choices=("get", "delete"))
    ap.add_argument("name")
    ap.add_argument("--file", required=True, help="记录文件")
    args = ap.parse_args()
    vault, records = system_vault(), read_records(args.file)
    try:
        if args.action == "get":
            text = base64.b64decode(vault.get(args.name, records.get(args.name, ""))).decode("utf-8")
            print("[password] " + json.dumps(text))
        else:
            vault.delete(args.name)
            if records.pop(args.name, None) is not None:
                write_records(args.file, records)
    except (VaultError, OSError, ValueError) as err:
        sys.exit("[error] %s" % err)


if __name__ == "__main__":
    main()
