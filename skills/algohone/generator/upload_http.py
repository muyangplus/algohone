#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
upload_http.py —— 上传大文件时，边发送边留意服务器有没有提前回应（纯标准库，不单独运行）。

反向代理拒绝过大的请求时，会在收到请求头后立即回应（例如 nginx 的 413），过一会儿就断开连接。
urllib 要发完才读取回应，只会看到“连接被断开”。这里在每发一块之前检查一次，能说出真正的原因，也不用等到断开。
"""

import re
import select
import ssl
from http import client
from urllib import request

BLOCK = 256 * 1024


class EarlyAnswer(OSError):
    """还没有发完，服务器已经给出结果。"""

    def __init__(self, status):
        super().__init__("HTTP %d" % status)
        self.status = status


class _Watching:
    """分块发送请求。每块单独计算超时，慢速线路上的大文件不会因为总时间长而失败。"""

    def send(self, data):
        if not isinstance(data, (bytes, bytearray)) or len(data) <= BLOCK:
            return super().send(data)
        view, heard = memoryview(data), b""
        for at in range(0, len(view), BLOCK):
            heard = self._listen(heard)
            super().send(view[at:at + BLOCK])
        return None

    def _listen(self, heard):
        """等到可以继续发送，返回目前收到的内容。得到最终的状态码时抛出 EarlyAnswer。"""
        timeout = self.sock.gettimeout()
        while True:
            readable, writable, _ = select.select([self.sock], [self.sock], [], timeout)
            if not readable and not writable:
                raise TimeoutError("timed out")
            if readable:
                self.sock.setblocking(False)
                try:
                    data = self.sock.recv(65536)
                    if not data:
                        raise ConnectionResetError("对方关闭了连接")
                    heard += data
                except (BlockingIOError, ssl.SSLWantReadError, ssl.SSLWantWriteError):
                    pass  # TLS 自己的消息，不是回应
                finally:
                    self.sock.settimeout(timeout)
                found = re.match(rb"HTTP/1\.[01] ([2-5]\d\d)", heard)
                if found:
                    raise EarlyAnswer(int(found.group(1)))
            if writable:
                return heard


class _HTTPConnection(_Watching, client.HTTPConnection):
    pass


class _HTTPSConnection(_Watching, client.HTTPSConnection):
    pass


class _HTTPHandler(request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_HTTPConnection, req)


class _HTTPSHandler(request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_HTTPSConnection, req, context=self._context)


def handlers(context=None):
    """交给 urllib.request.build_opener 的处理器。"""
    return [_HTTPHandler(), _HTTPSHandler(context=context)]


def cut_off(err):
    """连接建立之后被对方断开。没有连上与等待超时不算。"""
    reason = getattr(err, "reason", None)
    reason = reason if isinstance(reason, BaseException) else err
    return isinstance(reason, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, client.IncompleteRead, ssl.SSLEOFError, ssl.SSLZeroReturnError))
