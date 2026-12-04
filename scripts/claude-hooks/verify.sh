#!/usr/bin/env bash
# Stop hook: Claude cannot finish a turn with broken types, lint or critical tests.
# Exit 2 sends the output back to Claude. Skips when nothing changed or before the workspace exists.
set -uo pipefail
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0
[ -z "$(git status --porcelain -- . ':!docs/PROGRESS.md')" ] && exit 0

fail=0
run() { echo "▶ $*" >&2; "$@" 1>&2 || fail=1; }

if [ -f package.json ] && [ -f pnpm-workspace.yaml ]; then
  run pnpm -s typecheck
  run pnpm -s lint
  [ -d packages/test-critical ] && run pnpm -s --filter test-critical test
fi
if [ -f apps/ai-worker/pyproject.toml ]; then
  ( cd apps/ai-worker && run uv run ruff check . && run uv run pytest -q -x tests/unit ) || fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo "Checks failed. Fix them before finishing (CLAUDE.md: Definition of Done)." >&2
  exit 2
fi
exit 0
