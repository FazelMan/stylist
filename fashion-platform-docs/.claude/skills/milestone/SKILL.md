---
name: milestone
description: Implement one milestone of the fashion platform end to end from the docs spec, with tests first, verification and spec review. Invoke as /milestone M1.6
disable-model-invocation: true
---
Implement milestone $ARGUMENTS exactly as specified. The docs are the spec; the code must follow them.

1. **Load the spec.** Read CLAUDE.md, docs/README.md, docs/PROGRESS.md, the $ARGUMENTS section in docs/phases/*.md and every doc it references. Check prerequisites in the phase file's order line; if a prerequisite milestone is not DONE in PROGRESS.md, stop and say so.
2. **Plan.** Write a short plan in docs/PROGRESS.md under the milestone: files to create, DB migrations, endpoints, pages, tests. List every [تأیید شود] or [تصمیم مالک محصول] item the milestone touches under "Open questions" with the default you will use (config value, Fake adapter, feature flag). Then stop and show the plan to the owner; continue only after the owner approves.
3. **Tests first.** Turn every acceptance item and every applicable critical test into failing tests (Vitest/Jest, pytest, Playwright, PHPUnit as relevant). Critical tests go in packages/test-critical.
4. **Implement** in small steps. After each step run the relevant tests. Never call real AI providers, SMS or payment gateways in tests; use the Fake adapters. Pin exact dependency versions.
5. **Verify.** Run full typecheck, lint, all tests, and for UI the Playwright flows (RTL, Persian digits, mobile width 375px). Run `docker compose up` services if needed.
6. **Review.** Run the spec-reviewer subagent with $ARGUMENTS and the base ref of this milestone. Fix every MISSING, PARTIAL and WRONG item, then run it again until clean.
7. **Close.** Update docs/PROGRESS.md: status DONE, what was built, decisions taken, remaining open questions, and the human review checklist from the phase file for the owner. Commit with message `feat($ARGUMENTS): <summary>`.

Never edit spec files in docs/ (except PROGRESS.md and docs/adr/). If the spec looks wrong or contradictory, write it under "Open questions" and ask.
