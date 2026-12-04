"""临时把局域网上的某个端口转发到本机回环的代理端口。

背景：开发机的代理只监听 127.0.0.1，而 NAS 的 docker daemon 配了这个代理地址，
于是拉镜像时报 "connection refused"。开一个转发让 NAS 能借用，
不需要改 NAS 的网络设置，也不需要动用户的代理软件。

只监听单个局域网地址，进程退出即失效。配置从同目录 .env 读：

    PROXY_LISTEN_HOST=192.168.1.10   # 本机在局域网里的地址，必填
    PROXY_LISTEN_PORT=1082
    PROXY_TARGET_HOST=127.0.0.1      # 本地代理的地址
    PROXY_TARGET_PORT=1082
"""
from __future__ import annotations

import os
import socket
import sys
import threading
from pathlib import Path


def _load_env() -> None:
    p = Path(__file__).with_name(".env")
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env()

LISTEN = (os.environ.get("PROXY_LISTEN_HOST", ""), int(os.environ.get("PROXY_LISTEN_PORT", "1082")))
TARGET = (os.environ.get("PROXY_TARGET_HOST", "127.0.0.1"), int(os.environ.get("PROXY_TARGET_PORT", "1082")))


def pipe(a: socket.socket, b: socket.socket) -> None:
    try:
        while True:
            data = a.recv(65536)
            if not data:
                break
            b.sendall(data)
    except OSError:
        pass
    finally:
        for s in (a, b):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


def handle(client: socket.socket) -> None:
    try:
        upstream = socket.create_connection(TARGET, timeout=10)
    except OSError:
        client.close()
        return
    threading.Thread(target=pipe, args=(client, upstream), daemon=True).start()
    threading.Thread(target=pipe, args=(upstream, client), daemon=True).start()


def main() -> None:
    if not LISTEN[0]:
        sys.exit("缺少 PROXY_LISTEN_HOST：在 scripts/.env 里写本机在局域网里的地址。")
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(LISTEN)
    srv.listen(64)
    print(f"转发已启动 {LISTEN[0]}:{LISTEN[1]} → {TARGET[0]}:{TARGET[1]}", flush=True)
    while True:
        client, _ = srv.accept()
        handle(client)


if __name__ == "__main__":
    main()
