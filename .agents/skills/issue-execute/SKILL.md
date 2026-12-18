---
name: issue-execute
description: Implement a GitHub issue or local issue draft in the current session, using behavior-based TDD cycles with explicit RED and GREEN approvals.
agent: build
subagent: false
---

Execute the issue supplied in $ARGUMENTS. Perform each approved step in the current session and report its observed result. Keep the cycle list concise and omit copyable RED and GREEN prompts.

## Scope the remaining work

Use the issue-source rules in `docs/development/ai-workflow.md` to resolve a GitHub issue number or URL, or a local Markdown draft such as `docs/github-issues/029-idempotent-commands.md`. Read `AGENTS.md`, the issue's acceptance criteria and dependencies, relevant project documentation, the scoped diff, and existing tests. Preserve unrelated work in the checkout.

Map each criterion to existing evidence, an outstanding cycle, or a blocker. Group related subtasks around one observable behavior per cycle and order cycles by their dependencies. For the next cycle, identify the behavior, criteria, test path, likely implementation paths, and focused commands. Mark proposed new paths explicitly. If a criterion is already satisfied, verify its coverage using the applicable existing checks.

## Execute one TDD cycle at a time

1. **Approve RED.** Before editing a test, present the cycle, its requirements, the test path, and the expected failure. Ask for explicit approval to start RED for that cycle. An explicit instruction to start RED for that same cycle already provides approval.
2. **Run RED.** Follow `.agents/skills/tdd-red/SKILL.md` directly. After recording the intended failure, report the test path, exact command, and observed assertion or typecheck error. If the test passes or fails for an unrelated reason, investigate the existing coverage or the blocker and reassess the cycle before requesting GREEN.
3. **Approve GREEN.** Ask the user to approve the observed failing test and authorize the implementation. Approval to start RED applies only to RED. Wait for explicit approval of the observed RED before editing production code.
4. **Run GREEN.** Follow `.agents/skills/tdd-green/SKILL.md` directly. Keep the approved test intact, implement the smallest change, and run the applicable checks. Report changed paths, commands and results, blockers, and the next pending cycle. Return to RED approval for that cycle when ready.

Write approval requests and their immediate context in Spanish, preserving commands, identifiers, and exact errors. When resuming, verify that the approved test and reported failure still correspond to the current cycle before using the recorded approval. If the test or behavior changed materially, re-establish RED and get fresh approval for GREEN.

For documentation and configuration-only changes, apply the requested changes and run appropriate checks without creating an artificial TDD cycle. Before handover, verify every acceptance criterion and run the applicable checks in `AGENTS.md`. Follow the repository's commit and push policy.
