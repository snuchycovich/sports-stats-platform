# AI-assisted development

Work from the repository root and use [AGENTS.md](../../AGENTS.md) for repository conventions and checks. Start a session for one issue and keep RED and GREEN for the same cycle together. Write issues and implementation instructions in English. Choose your assistant and its settings in your own environment.

## Issue source

- For a published issue, give the assistant its GitHub URL or number. In this repository, `gh issue view NUMBER --json number,title,body,state,url` reads the ticket. Use the URL when the number could refer to another repository.
- For an unpublished draft, give the assistant a path such as `docs/github-issues/029-idempotent-commands.md`. These drafts are ignored by Git and may only exist in the original checkout. Their logical `ISSUE-029` identifiers are distinct from GitHub issue numbers.
- If both a published ticket and a local draft are identified, use the published criteria. When the ticket is inaccessible, request its body or an explicit local draft before acting on missing criteria.

## Run one cycle

1. Give the assistant the issue reference and one observable behavior. Ask it to follow the [RED instructions](../../.agents/skills/tdd-red/SKILL.md) and stop after reporting the expected failure.
2. Review and approve the failing test. Then ask the assistant to follow the [GREEN instructions](../../.agents/skills/tdd-green/SKILL.md) for that test.
3. If you resume in a new session, state that the test was approved and include its path, behavior, and expected failure.

For a complex issue, ask for a read-only plan first. Identify criteria already covered on the branch, dependencies, and the remaining TDD cycles. Record any clarified rules or architectural decisions in the issue or its referenced documentation.

### Optional OpenCode commands

OpenCode users can invoke the same workflow with the project commands:

```text
/issue-plan docs/github-issues/029-idempotent-commands.md
/tdd-red docs/github-issues/029-idempotent-commands.md Cover a retry after the first command committed but its response was lost.
/tdd-green
```

Use either a draft path that exists in your checkout or a published issue reference. Run `/issue-plan` when you need a plan and switch back to Build mode before RED. Wait for RED and approve the test before invoking GREEN.

## Measure the five-issue pilot

Keep the RED approval and handover checks consistent across issues. Record active work time from opening the issue to acceptance, interventions, and review rounds requiring edits. Use the usage counters available in your tool. If the issue spans several sessions, sum their counters. Leave missing measurements blank.

With OpenCode, list the sessions and read the aggregate counters for the issue's session ID:

```sh
opencode session list -n 10
opencode api session.get --param "sessionID=SESSION_ID" | jq -e '.data | {tokens, cost}'
```

For aggregate project usage in OpenCode, run `opencode stats --project . --days 14 --cost`.

| Issue and session IDs | Area | Active min | Input | Output | Reasoning | Cache read | Cache write | Interventions | Review rounds with edits |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | | | | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |
| 4 | | | | | | | | | |
| 5 | | | | | | | | | |

Compare time, token use, and review rework with similar previously accepted issues where records exist. Keep cache settings stable during the pilot.
