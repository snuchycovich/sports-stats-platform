---
name: tdd-green
description: Implement the minimum change for a reviewed failing test without editing that test.
disable-model-invocation: true
argument-hint: "[approved test path] [behavior]"
---

Run the green step in `AGENTS.md` using the red result from this session or the supplied approved test and behavior. If this file was expanded as a command, use the arguments below.

$ARGUMENTS

1. Identify the approved red test and its expected failure. Read the test and the production entry point it exercises. If the test or approval is unclear, stop and ask for the missing information.
2. Implement the minimum production change through the existing entry point and follow the conventions of the package it touches. Keep the tests as reviewed. If a reviewed test looks wrong, stop and explain.
3. Run the relevant package typechecks and matching test projects per `AGENTS.md`. Refactor only while the tests remain green. Run the issue handover checks when the issue is ready to deliver.
4. Report the changed files, check results, and blockers. Follow the repository's commit and push policy.
