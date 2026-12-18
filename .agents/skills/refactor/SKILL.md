---
name: refactor
description: Refactor an app or package, optionally focusing on one file or symbol, while preserving observable behavior and using the repository's configured quality checks.
agent: build
subagent: false
---

Refactor the scope supplied in $ARGUMENTS.

## Resolve the scope and establish a baseline

- Accept an app or package directory or exact workspace package name. An optional second argument selects a file or symbol inside it. Examples include `/refactor apps/api`, `/refactor @stats/domain`, and `/refactor apps/api PlaysController`. Accept file paths relative to the repository or selected workspace. Ask for clarification if the workspace or selector is ambiguous, or the selector cannot be resolved inside it.
- Read `AGENTS.md`, the relevant architecture and behavior documentation, the scoped diff, and tests at the affected entry points. Identify callers and consumers whose behavior the change could affect. Keep edits in the selected scope and preserve unrelated work.
- From the repository root, run the configured lint command on the workspace or selected file, its package typecheck, and the relevant tests. In this repository, use `pnpm lint <path>` and the check matrix in `AGENTS.md`. Record relevant diagnostics by configured rule, severity, and location, including warnings. Respect the effective configuration and its overrides, including test-file exceptions. For a symbol target, use the containing file for lint and focus on diagnostics related to the symbol.
- Inspect the selected code for concrete readability or duplication problems even when lint passes. Establish a green behavioral baseline for the code being changed. When meaningful coverage is missing, add a focused characterization test and verify that it passes against the existing implementation before refactoring. Report baseline failures and resolve or isolate their cause before relying on the affected checks.

## Refactor in small, coherent groups

- **Behavior.** Preserve public signatures, outputs, error and status semantics, and the timing and order of observable effects, including persistence and transactions.
- **Control flow.** Reduce cognitive complexity and nested conditionals by making the main flow and failure paths explicit. Prefer named predicates, early returns, or focused helpers where they improve readability and preserve evaluation order.
- **Duplication.** Extract a repeated string when its occurrences express the same concept. Share an implementation when functions have the same responsibility and should evolve together. Preserve meaningful entry points and domain terms.
- **Boundaries.** Keep deterministic business logic in the domain package, shared external-data validation in contracts, and framework and I/O concerns in the apps. Check dependencies before moving logic. Reuse an existing helper only when its semantics and ownership fit.
- **Scope.** Make the smallest change that addresses an observed problem. Keep lint thresholds, rules, and suppressions as configured. If a candidate fix would change behavior or require wider edits, report it separately. Handle an authorized behavior fix under the repository's RED and GREEN process.

## Verify and report

After each coherent group, rerun the focused lint and tests. Verify the affected package typecheck and relevant consumer checks before handover. Review the final scoped diff for unrelated edits and run the applicable checks in `AGENTS.md`.

Report the files changed, the commands and results, and remaining issues. When lint diagnostics motivated the work, give before and after counts for the relevant rules within the same scope. Include the reason for any diagnostic left open. If nothing actionable remains, report the evidence and verification status.
