"""
导入后，本程序的输出固定为 UTF-8。

Windows 上把输出存成文件或交给其他程序时，Python 默认使用系统编码，写不出中文就会报错，写得出也常常读成乱码。
直接显示在终端时不受影响。由它启动的 Python 程序（例如数据生成器）同样处理。
已经用环境变量 PYTHONIOENCODING 指定编码时，按指定的来。
"""
import os
import sys

if not os.environ.get("PYTHONIOENCODING"):
    os.environ["PYTHONIOENCODING"] = "utf-8"
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, "reconfigure") and (_stream.encoding or "").lower() not in ("utf-8", "utf8"):
            _stream.reconfigure(encoding="utf-8", errors=_stream.errors)
