# AI-assisted development

Run OpenCode from the repository root. Start a session for one issue and keep RED and GREEN for the same cycle together. Write issues and implementation instructions in English.

## Issue source

- For a published issue, give OpenCode its GitHub URL or number. In this repository, `gh issue view NUMBER --json number,title,body,state,url` reads the ticket. Use the URL when the number could refer to another repository.
- For an unpublished draft, give OpenCode a path such as `docs/github-issues/029-idempotent-commands.md`. These drafts are ignored by Git and may only exist in the original checkout. Their logical `ISSUE-029` identifiers are distinct from GitHub issue numbers.
- If both a published ticket and a local draft are identified, use the published criteria. When the ticket is inaccessible, request its body or an explicit local draft before acting on missing criteria.

## Run one cycle

Give the RED command one observable behavior from the issue. For example, from a checkout containing the local draft:

```text
/tdd-red docs/github-issues/029-idempotent-commands.md Cover a retry after the first command committed but its response was lost.
```

Review the test and the report of the expected failure. When you approve that test, run:

```text
/tdd-green
```

If you resume in a new session, state that the test was approved and include its path, behavior, and expected failure. Use ChatGPT when an issue needs a rule clarified, an architectural choice, or an independent review. Capture the resulting decision in the issue or its referenced documentation.

## Choose a model

OpenCode defaults to Sonnet 5.5 `medium` in this repository. Use it for well-defined contract, component, and API work. Keep the same model across RED and GREEN when it is making progress.

Use `/models` to select Opus for work that crosses layers or depends on ambiguous invariants, such as a database commit followed by a transport failure. Switch when attempts repeat without new evidence. Keep the accepted test, exact failure, and scoped diff in the handoff. The TDD commands use the model selected in your session.
