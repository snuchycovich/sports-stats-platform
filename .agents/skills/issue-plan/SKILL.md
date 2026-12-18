---
name: issue-plan
description: Prepare a read-only TDD plan for a GitHub issue or local issue draft, with behavior-based cycles and separate RED and GREEN prompts.
agent: plan
subagent: false
---

Plan this issue in read-only mode: $ARGUMENTS

## Resolve the issue and inspect the branch

- Accept a GitHub issue number or URL, or a Markdown path such as `docs/github-issues/029-idempotent-commands.md`. Follow the issue-source rules in `docs/development/ai-workflow.md`. Use the published criteria when both sources are provided, and keep local draft identifiers distinct from GitHub issue numbers.
- Read the issue's goal, scope, subtasks, acceptance criteria, required tests, and dependencies. Inspect the current branch, scoped diff, relevant documentation, production entry points, and existing tests.
- Map each criterion and required scenario to existing coverage, a remaining cycle, or a blocker. Cite inspected code and tests with `path:line` where available. Distinguish tests inspected from checks actually run. If a requirement is already satisfied, report its evidence and any verification still needed.

## Plan the TDD cycles

Group related subtasks when they establish one observable behavior. Keep unrelated behaviors in separate cycles and order dependent cycles after their prerequisites. Preserve the issue's scope and required scenarios.

Write the plan in English unless the user asks for an explanation in another language. For each cycle, give its goal, acceptance criteria, dependencies, and concrete repository-relative paths. Mark proposed new paths as such. Produce two separate, copyable fenced Markdown blocks in English:

- **`/tdd-red`** — Include the issue reference, cycle goal, requirements, test file and public entry point, relevant fixtures, expected failure, focused test command, and affected package typecheck. The prompt must direct the executor to follow `.agents/skills/tdd-red/SKILL.md`, edit only the test, and stop after reporting the result.
- **`/tdd-green`** — Include the same issue reference and cycle goal, acceptance criteria, likely production and documentation paths, and checks to rerun. The prompt must direct the executor to follow `.agents/skills/tdd-green/SKILL.md`, require explicit approval of the observed RED, and implement the smallest change while preserving the approved test.

If the issue only changes documentation or configuration, specify appropriate verification instead of artificial RED/GREEN tests. If nothing remains, report the evidence and any unverified criteria.

## Hand off for approval

Keep this invocation read-only. Present the plan and, when there is an actionable cycle, ask for approval to start its RED step. The user's explicit instruction to start that RED step also counts as approval.

Every RED handoff must report the test path, command, and observed assertion or typecheck error. Ask the user to approve the failing test and authorize GREEN only after the intended failure is observed. When the test already passes or fails for an unrelated reason, report the evidence and revisit the cycle before asking to implement. Write approval requests and their immediate context in Spanish, preserving commands, identifiers, and exact errors.

After GREEN, report changed files, commands and results, blockers, and the next pending cycle. Before starting a new RED, get approval for that cycle. When resuming, carry forward the observed RED result and its approval. After the last cycle, check all acceptance criteria and run the handover checks in `AGENTS.md`. For a high-risk change, list `/review-issue` as an optional final review.
