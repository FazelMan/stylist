#!/usr/bin/env bash
# PreToolUse: blocks edits that must never happen (exit 2 = block, stderr goes back to Claude).
set -euo pipefail
input="$(cat)"
file="$(printf '%s' "$input" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write((j.tool_input&&j.tool_input.file_path)||"")}catch{process.stdout.write("")}})')"
[ -z "$file" ] && exit 0
rel="${file#"$PWD"/}"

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
