#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds libtinyasr from the pinned commit into the given directory (default: the worker's models
# folder). The crate has no dependencies and the clone brings only its source, not its models.
set -euo pipefail
REV=39021c5372df3d311c9968583c60331e03ab097b
out="${1:-$(cd "$(dirname "$0")/.." && pwd)/models/tinyasr}"
mkdir -p "$out"
src="$(mktemp -d)"
trap 'rm -rf "$src"' EXIT
git -C "$src" init -q
git -C "$src" remote add origin https://github.com/dkaraush/tinyasr.git
git -C "$src" sparse-checkout set --no-cone '/src/' '/include/' '/Cargo.toml' '/README.md' '/LICENSE'
git -C "$src" fetch -q --depth 1 --filter=blob:none origin "$REV"
git -C "$src" checkout -q --detach "$REV"
(cd "$src" && cargo rustc --release --features c-api --crate-type cdylib)
for f in libtinyasr.so libtinyasr.dylib; do
  if [ -f "$src/target/release/$f" ]; then cp "$src/target/release/$f" "$out/$f"; fi
done
ls -l "$out"
