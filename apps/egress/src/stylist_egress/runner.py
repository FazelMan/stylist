"""The sing-box process: `check` before every start, one running instance, Clash API switching."""

import json
import re
import secrets
import socket
import subprocess
import time
from pathlib import Path
from typing import Any

import httpx

from stylist_egress.singbox import CLASH_ADDR, SELECTOR, Member, render, tag_of

MAX_ERROR = 200
# sing-box colours its log and prefixes a level and a timer: "\x1b[31mFATAL\x1b[0m[0000] …".
_NOISE = re.compile(r"\x1b\[[0-9;]*m|^[A-Z]+\[\d+\]\s*")


class SingBox:
    def __init__(self, binary: str, workdir: Path, listen_port: int) -> None:
        self._bin = binary
        self._dir = workdir
        self._port = listen_port
        self._proc: subprocess.Popen[bytes] | None = None
        self._secret = secrets.token_urlsafe(24)

    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def _write(self, name: str, config: dict[str, Any]) -> Path:
        self._dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        path = self._dir / name
        path.write_text(json.dumps(config))
        path.chmod(0o600)
        return path

    def _check(self, config: dict[str, Any]) -> str | None:
        """None when sing-box accepts the config, else the first line of its complaint."""
        path = self._write("check.json", config)
        try:
            done = subprocess.run(  # noqa: S603 - fixed binary, our own file
                [self._bin, "check", "-c", str(path)],
                capture_output=True,
                timeout=30,
                check=False,
            )
        finally:
            path.unlink(missing_ok=True)
        if done.returncode == 0:
            return None
        lines = done.stderr.decode(errors="replace").strip().splitlines()
        last = _NOISE.sub("", _NOISE.sub("", lines[-1])) if lines else f"exit {done.returncode}"
        return last.strip()[:MAX_ERROR]

    def usable(self, members: list[Member], dns: list[str]) -> tuple[list[Member], dict[str, str]]:
        """Drops the members sing-box refuses (each checked alone when the whole set fails)."""
        whole = render(members, selected=None, dns_servers=dns, clash_secret=self._secret)
        if not members or self._check(whole) is None:
            return members, {}
        good: list[Member] = []
        errors: dict[str, str] = {}
        for m in members:
            alone = render([m], selected=None, dns_servers=dns, clash_secret=self._secret)
            problem = self._check(alone)
            if problem is None:
                good.append(m)
            else:
                errors[m.id] = problem
        return good, errors

    def start(self, members: list[Member], dns: list[str], selected: str | None) -> None:
        self.stop()
        config = render(
            members,
            selected=selected,
            dns_servers=dns,
            clash_secret=self._secret,
            listen_port=self._port,
        )
        path = self._write("config.json", config)
        self._proc = subprocess.Popen(  # noqa: S603 - fixed binary, our own file
            [self._bin, "run", "-c", str(path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        self._wait_ready()

    def _wait_ready(self, timeout_s: float = 15) -> None:
        """Until the Clash API answers (sing-box binds every inbound before it), or it exits."""
        host, port = CLASH_ADDR.split(":")
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline and self.running:
            try:
                socket.create_connection((host, int(port)), 0.5).close()
                return
            except OSError:
                time.sleep(0.2)

    def stop(self) -> None:
        if self._proc is None:
            return
        self._proc.terminate()
        try:
            self._proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self._proc.kill()
            self._proc.wait(timeout=5)
        self._proc = None

    def switch(self, proxy_id: str | None) -> bool:
        """Points the selector at a member (None = direct) and drops the open connections."""
        headers = {"Authorization": f"Bearer {self._secret}"}
        base = f"http://{CLASH_ADDR}"
        try:
            with httpx.Client(timeout=5, trust_env=False) as client:
                resp = client.put(
                    f"{base}/proxies/{SELECTOR}", json={"name": tag_of(proxy_id)}, headers=headers
                )
                if resp.status_code >= 300:
                    return False
                client.delete(f"{base}/connections", headers=headers)
        except httpx.HTTPError:
            return False
        return True
