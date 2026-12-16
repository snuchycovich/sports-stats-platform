---
description: Inspect an issue and scope the remaining TDD cycles on this branch
agent: plan
subagent: false
---

Plan this issue in read-only mode: $ARGUMENTS

Resolve the source using `docs/development/ai-workflow.md`. Inspect the current branch, relevant documentation sections, and tests at the affected entry points. Keep GitHub and repository files unchanged.

- Mark acceptance criteria with existing coverage and cite the relevant code or tests. Distinguish inspected coverage from checks actually run.
- Identify blockers and any prerequisite not present in this checkout.
- Group the remaining criteria into behavior-based RED/GREEN cycles. For each, name the observable outcome, a likely test entry point, and the matching check from `AGENTS.md`. If no behavior remains, report the evidence and any verification still needed.

Stop after presenting the plan.
