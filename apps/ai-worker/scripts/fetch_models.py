"""Downloads the local models of config/local_models.yaml into LOCAL_MODELS_DIR, from the pinned
revision, and verifies each file's sha256 (a mismatch deletes the file and fails).

    uv run python scripts/fetch_models.py [--with-optional]
"""

import argparse
import hashlib
import os
import sys
from pathlib import Path

import httpx
import yaml

ROOT = Path(__file__).resolve().parents[1]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--with-optional", action="store_true")
    args = parser.parse_args()
    manifest = yaml.safe_load((ROOT / "config" / "local_models.yaml").read_text())
    target = Path(os.environ.get("LOCAL_MODELS_DIR") or ROOT / "models")
    for name, spec in manifest["models"].items():
        for part, f in spec["files"].items():
            if f.get("optional") and not args.with_optional:
                continue
            dest = target / name / Path(f["path"]).name
            if dest.exists() and sha256(dest) == f["sha256"]:
                print(f"{name}/{part}: ok")
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            url = spec["url"].format(revision=spec["revision"], path=f["path"])
            tmp = dest.with_suffix(".part")
            with httpx.stream("GET", url, follow_redirects=True, timeout=120) as res:
                res.raise_for_status()
                with tmp.open("wb") as out:
                    for chunk in res.iter_bytes(1 << 20):
                        out.write(chunk)
            if sha256(tmp) != f["sha256"]:
                tmp.unlink()
                print(f"{name}/{part}: sha256 mismatch", file=sys.stderr)
                return 1
            tmp.replace(dest)
            print(f"{name}/{part}: downloaded {dest.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
