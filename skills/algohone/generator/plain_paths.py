# -*- coding: utf-8 -*-
"""
plain_paths.py —— 让 checker、interactor、校验程序与生成器在 Windows 上打得开含中文的路径。

Windows 把命令行交给 C++ 程序时先转换成系统编码，写不出的字变成问号，程序因此打不开文件。
相对路径不包含上层目录的名字，所以改为在文件所在的目录中启动程序，只传文件名。
导入后，临时目录也改用纯英文的短路径：用户名是中文时，编译器与 Java 打不开默认的临时目录。
其他系统上不改动。
"""

import os
import shutil
import tempfile


def use_plain_temp():
    """临时目录含中文时换成它的短路径，由本程序启动的编译器同样使用。没有短路径时保持原样。"""
    if os.name != "nt" or tempfile.gettempdir().isascii():
        return
    import ctypes
    buffer = ctypes.create_unicode_buffer(1024)
    length = ctypes.windll.kernel32.GetShortPathNameW(tempfile.gettempdir(), buffer, len(buffer))
    if 0 < length < len(buffer) and buffer.value.isascii():
        tempfile.tempdir = os.environ["TEMP"] = os.environ["TMP"] = buffer.value


use_plain_temp()


def plain_paths(folder, *paths):
    """返回 (启动程序时所在的目录, 各个参数)，目录为 None 表示不用改变。

    folder 是可以写入的临时目录。不在其中的文件先复制进去；还不存在的文件由程序写出，必须在 folder 中。
    """
    if os.name != "nt" or all(path.isascii() for path in paths):
        return None, list(paths)
    return folder, [_plain(folder, path, index) for index, path in enumerate(paths)]


def _plain(folder, path, index):
    path, folder = os.path.abspath(path), os.path.abspath(folder)
    if path.isascii():
        return path
    if path.startswith(folder + os.sep):
        name = os.path.relpath(path, folder)
        if name.isascii():
            return name
    name = "given%d.txt" % index
    shutil.copyfile(path, os.path.join(folder, name))
    return name
