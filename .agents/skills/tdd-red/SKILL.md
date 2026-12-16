---
name: tdd-red
description: Verify a failing test for one behavior specified by an issue, test plan, or inline requirement.
disable-model-invocation: true
argument-hint: <issue path, GitHub issue, or spec> [behavior]
---

Run the red step in `AGENTS.md` for the supplied issue or spec and selected behavior. If this file was expanded as a command, use the arguments below.

$ARGUMENTS

1. Resolve the issue source as described in `docs/development/ai-workflow.md`. Read the acceptance criteria, and existing tests and entry points on this branch. Respect the issue scope and reuse existing fixtures and public interfaces. Pick one coherent behavior for this cycle. If the selection is material and ambiguous, ask which behavior to test.
2. Add the smallest test that observes the behavior through the appropriate entry point. Follow existing test placement for the package, including integration and component tests. Apply domain invariants when the behavior belongs to the domain. Edit test code only.
3. Run the package typecheck and matching test project per `AGENTS.md`. Confirm the intended assertion fails, or use the package typecheck as the red signal for a type-only case. A syntax error, invalid import, or unavailable test dependency is a blocker.
4. If existing coverage or the proposed test passes, report the evidence and stop. If red is verified, report the test path, command, and expected failure, then stop for review before green.
