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

## Plan a complex issue

Run `/issue-plan <issue path, number, or URL>` when the issue spans several behaviors or packages. The command inspects the current checkout in Plan mode and returns remaining TDD cycles. Select a behavior and switch to Build mode before running RED.

## Choose a model

OpenCode defaults to Sonnet 5.5 `medium` in this repository. Use it for well-defined contract, component, and API work. Keep the same model across RED and GREEN when it is making progress.

Use `/models` to select Opus for work that crosses layers or depends on ambiguous invariants, such as a database commit followed by a transport failure. Switch when attempts repeat without new evidence. Keep the accepted test, exact failure, and scoped diff in the handoff. The TDD commands use the model selected in your session.

## Measure the five-issue pilot

Keep the RED approval and handover checks consistent across issues. Record active work time from opening the issue to acceptance, the actual models used, interventions, and review rounds requiring edits. If the issue spans several sessions, record and sum all of their token counters. Leave missing measurements blank.

Use the current repository directory to list sessions, pick the issue's session ID, and read its aggregate counters:

```sh
opencode session list -n 10
opencode api session.get --param "sessionID=SESSION_ID" | jq -e '.data | {tokens, cost}'
```

Record the token counts as OpenCode reports them. The cost field is OpenCode's reported cost. Use the provider's billing or quota records when you need actual charges or allowance use. For project-wide context run `opencode stats --project . --days 14 --models --cost`.

| Issue and session IDs | Area and models | Active min | Input | Output | Reasoning | Cache read | Cache write | Interventions | Review rounds with edits |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | | | | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |
| 4 | | | | | | | | | |
| 5 | | | | | | | | | |

Compare time, token use, and review rework with similar previously accepted issues where records exist. Keep cache settings stable during the pilot. Use the results to decide which issue types routinely benefit from Sonnet and where Opus lowers rework.
