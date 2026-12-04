"""通过 SSH 在 NAS 上执行命令、上传文件。

群晖没开 SFTP 子系统，scp/sftp 都用不了，所以：
  - 传文件走 exec_command("cat > path") + stdin，SSH channel 是二进制安全的
  - 执行命令走 exec_command，需要 root 的自己套 sudo

配置从环境变量读，或写在同目录的 .env 里（已被 .gitignore 排除，不会进仓库）。
.env 格式：

    NAS_HOST=192.168.1.10
    NAS_USER=your-name
    NAS_PASSWORD=your-password

**不要把密码直接写进这个文件** —— 这是要提交到公开仓库的代码。
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import paramiko

DOCKER = "/usr/local/bin/docker"


def _load_env() -> None:
    """读同目录的 .env，只填空，不覆盖已有的环境变量。"""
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

HOST = os.environ.get("NAS_HOST", "")
USER = os.environ.get("NAS_USER", "")
PASSWORD = os.environ.get("NAS_PASSWORD", "")


def _require_config() -> None:
    missing = [k for k, v in (("NAS_HOST", HOST), ("NAS_USER", USER), ("NAS_PASSWORD", PASSWORD)) if not v]
    if missing:
        sys.exit(
            "缺少配置：" + "、".join(missing) +
            "\n在 scripts/.env 里写（每行 KEY=VALUE），或导成环境变量。参考 scripts/.env.example。"
        )


def client() -> paramiko.SSHClient:
    _require_config()
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(
        HOST, username=USER, password=PASSWORD,
        timeout=20, banner_timeout=20, auth_timeout=20,
        look_for_keys=False, allow_agent=False,
    )
    return c


def run(c: paramiko.SSHClient, cmd: str, sudo: bool = False, timeout: int = 600) -> tuple[int, str]:
    if sudo:
        cmd = f"echo '{PASSWORD}' | sudo -S -p '' sh -c {shquote(cmd)}"
    stdin, stdout, stderr = c.exec_command(cmd, timeout=timeout, get_pty=False)
    out = stdout.read().decode("utf-8", "replace")
    err = stderr.read().decode("utf-8", "replace")
    rc = stdout.channel.recv_exit_status()
    return rc, (out + err).strip()


def shquote(s: str) -> str:
    return "'" + s.replace("'", "'\\''") + "'"


def upload(c: paramiko.SSHClient, local: str, remote: str, sudo: bool = False) -> None:
    data = Path(local).read_bytes()
    cmd = f"cat > {shquote(remote)}"
    if sudo:
        cmd = f"echo '{PASSWORD}' | sudo -S -p '' sh -c {shquote(cmd)}"
    stdin, stdout, stderr = c.exec_command(cmd, timeout=600)
    stdin.write(data)
    stdin.flush()
    stdin.channel.shutdown_write()
    rc = stdout.channel.recv_exit_status()
    if rc != 0:
        raise RuntimeError(f"上传失败 rc={rc}: {stderr.read().decode('utf-8', 'replace')}")


if __name__ == "__main__":
    action = sys.argv[1]
    with client() as c:
        if action == "run":
            rc, out = run(c, sys.argv[2], sudo="--sudo" in sys.argv)
            print(out)
            sys.exit(rc)
        elif action == "upload":
            upload(c, sys.argv[2], sys.argv[3], sudo="--sudo" in sys.argv)
            print(f"已上传 {sys.argv[2]} → {sys.argv[3]}")
