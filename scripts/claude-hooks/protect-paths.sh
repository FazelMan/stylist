#!/usr/bin/env bash
# PreToolUse: blocks edits that must never happen (exit 2 = block, stderr goes back to Claude).
# Paths are checked relative to the project root ($CLAUDE_PROJECT_DIR, else the git top level),
# never the shell's current directory, so a cd into a subfolder cannot bypass the rules.
set -euo pipefail
input="$(cat)"
root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"

# Prints "<absolute path>\t<path relative to root>" for file_path (Edit/MultiEdit/Write) or notebook_path (NotebookEdit).
# Relative inputs are resolved against the current directory and ".." segments are normalized.
paths="$(printf '%s' "$input" | ROOT="$root" node -e '
const path = require("path");
let s = "";
process.stdin.on("data", d => (s += d)).on("end", () => {
  let p = "";
  try {
    const t = JSON.parse(s).tool_input || {};
    p = t.file_path || t.notebook_path || "";
  } catch {}
  if (!p) return;
  const abs = path.resolve(p);
  process.stdout.write(abs + "\t" + path.relative(path.resolve(process.env.ROOT), abs));
});')"
[ -z "$paths" ] && exit 0
file="${paths%%$'\t'*}"
rel="${paths#*$'\t'}"

# Outside the project: not ours to police.
[[ "$rel" == ../* || "$rel" == ".." || "$rel" == /* ]] && exit 0

# 1) Secrets: never write real env files (only .env.example).
case "$(basename "$rel")" in
  .env|.env.local|.env.production)
    echo "BLOCKED: writing $rel is not allowed. Update .env.example instead." >&2; exit 2;;
esac

# 2) Applied Prisma migrations are immutable. New migrations must be created with 'prisma migrate dev'.
if [[ "$rel" == packages/db/prisma/migrations/*/migration.sql ]] && [ -f "$file" ]; then
  echo "BLOCKED: $rel is an existing migration. Create a new migration instead of editing it (CLAUDE.md, Prisma Migrate only)." >&2; exit 2
fi

# 3) Docs are the spec: Claude may only change docs/PROGRESS.md and docs/adr/*. Spec changes go through the owner.
if [[ "$rel" == docs/* ]] && [[ "$rel" != docs/PROGRESS.md ]] && [[ "$rel" != docs/adr/* ]]; then
  echo "BLOCKED: $rel is part of the spec. Do not edit specs; write the question or proposed change in docs/PROGRESS.md under 'Open questions' and ask the owner." >&2; exit 2
fi
exit 0
