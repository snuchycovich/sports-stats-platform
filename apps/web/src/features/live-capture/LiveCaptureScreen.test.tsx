import type { ContractIssue } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInMemoryCaptureService } from "./capture-service";
import type { CaptureService } from "./capture-service";
import type { LoadedGame } from "./game-package/load-game";
import { labels } from "./labels";
import { LiveCaptureScreen } from "./LiveCaptureScreen";

const deepFreeze = <T,>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const homeName = referenceGameSetup.home.name;
const awayName = referenceGameSetup.away.name;

const ready: LoadedGame = deepFreeze({
  kind: "ready",
  setup: referenceGameSetup,
  gameRevision: 1,
  ruleset: PROTOTYPE_RULESET,
  output: calculateGame({ setup: referenceGameSetup, plays: [] }, PROTOTYPE_RULESET),
});

const invalidIssues: readonly ContractIssue[] = [
  { path: ["setup", "gameId"], code: "game_mismatch", message: "Wrong game." },
  {
    path: ["setup", "rosters", "home", "entries", 1, "jerseyNumber"],
    code: "duplicate_jersey",
    message: "Duplicate jersey.",
  },
];

const invalid: LoadedGame = deepFreeze({ kind: "invalid", issues: invalidIssues });

const notFound: LoadedGame = deepFreeze({ kind: "not_found" });

const unavailable: LoadedGame = deepFreeze({ kind: "unavailable" });

/** The description of a term in a description list (`<dt>` followed by `<dd>`). */
const descriptionOf = (container: HTMLElement, term: string): string | null | undefined =>
  within(container).getByText(term, { selector: "dt" }).nextElementSibling?.textContent;

const expectNoTeamData = (): void => {
  expect(screen.queryByText(homeName, { exact: false })).toBeNull();
  expect(screen.queryByText(awayName, { exact: false })).toBeNull();
  expect(screen.queryByRole("region", { name: "Teams" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Situation" })).toBeNull();
};

afterEach(() => {
  cleanup();
});

describe("LiveCaptureScreen", () => {
  describe("with a ready game", () => {
    it("names both teams", () => {
      render(<LiveCaptureScreen game={ready} />);
      const teams = screen.getByRole("region", { name: "Teams" });

      expect(within(teams).getByText(homeName)).toBeTruthy();
      expect(within(teams).getByText(awayName)).toBeTruthy();
    });

    it("shows possession, down and distance, and ball position", () => {
      render(<LiveCaptureScreen game={ready} />);
      const situation = screen.getByRole("region", { name: "Situation" });

      expect(descriptionOf(situation, labels.possession)).toBe(homeName);
      expect(descriptionOf(situation, labels.down)).toBe("1st & 10");
      expect(descriptionOf(situation, labels.ballOn)).toBe(`${homeName} 25`);
    });

    it("takes its terms from the English labels", () => {
      expect([labels.possession, labels.down, labels.ballOn]).toStrictEqual([
        "Possession",
        "Down",
        "Ball on",
      ]);
    });

    it("shows a visible Provisional status explaining that results are not validated", () => {
      render(<LiveCaptureScreen game={ready} />);
      const status = screen.getByRole("status");

      expect(status.textContent).toMatch(/provisional/i);
      expect(status.textContent).toMatch(/not (yet )?validated/i);
      expect(status.hidden).toBe(false);
      expect(status.getAttribute("aria-hidden")).not.toBe("true");
    });
  });

  it("alerts that the game package could not be read, without team data", () => {
    render(<LiveCaptureScreen game={invalid} />);

    expect(screen.getByRole("alert").textContent).toMatch(/game package could not be read/i);
    expectNoTeamData();
  });

  it("lists each issue's path and code under Technical details in the alert", () => {
    render(<LiveCaptureScreen game={invalid} />);
    const alert = screen.getByRole("alert");
    const details = within(alert).getByRole("group");

    expect(details.tagName).toBe("DETAILS");
    expect(within(details).getByText("Technical details", { selector: "summary" })).toBeTruthy();
    const items = within(details).getAllByRole("listitem");
    expect(items).toHaveLength(invalidIssues.length);
    invalidIssues.forEach((issue, index) => {
      expect(items[index]?.textContent).toContain(issue.path.join("."));
      expect(items[index]?.textContent).toContain(issue.code);
    });
  });

  it("says Game not found, without team data", () => {
    render(<LiveCaptureScreen game={notFound} />);

    expect(screen.getByText("Game not found")).toBeTruthy();
    expectNoTeamData();
  });

  it("alerts that the game is unavailable, without team data", () => {
    render(<LiveCaptureScreen game={unavailable} />);

    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/i);
    expectNoTeamData();
  });

  describe.each<{ name: string; game: LoadedGame }>([
    { name: "ready", game: ready },
    { name: "invalid", game: invalid },
    { name: "not_found", game: notFound },
    { name: "unavailable", game: unavailable },
  ])("in the $name state", ({ game }) => {
    it("has a main landmark headed Live capture", () => {
      render(<LiveCaptureScreen game={game} />);
      const main = screen.getByRole("main");

      expect(within(main).getByRole("heading", { level: 1, name: "Live capture" })).toBeTruthy();
    });

    it("renders the same markup for the same frozen game", () => {
      const first = render(<LiveCaptureScreen game={game} />).container.innerHTML;
      cleanup();
      const second = render(<LiveCaptureScreen game={game} />).container.innerHTML;

      expect(second).toBe(first);
    });
  });

  it("gives each section of a ready game its own heading", () => {
    render(<LiveCaptureScreen game={ready} />);

    for (const name of ["Teams", "Situation"]) {
      const region = screen.getByRole("region", { name });
      expect(within(region).getByRole("heading", { level: 2, name })).toBeTruthy();
    }
  });
});

describe("LiveCaptureScreen rush entry", () => {
  const renderCapture = () => {
    const adapter = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    const savePlay = vi.fn<CaptureService["savePlay"]>(adapter.savePlay);
    const captureService: CaptureService = { ...adapter, savePlay };
    const props = { game: ready, captureService };
    render(<LiveCaptureScreen {...props} />);
    return savePlay;
  };

  const runner = { kind: "identified", playerId: "home-22" } satisfies NonNullable<
    Extract<PlayDraft, { family: "rush" }>["ballCarrier"]
  >;
  const openRush = () => fireEvent.click(screen.getByRole("button", { name: "Rush" }));
  const carrier = () => screen.getByRole("combobox", { name: "Ball carrier" });
  const jersey = () => screen.getByRole("spinbutton", { name: /jersey number/i });
  const yards = () => screen.getByRole("spinbutton", { name: "Rushing yards" });
  const save = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save play" }));
    });
  const enterYards = (value: string) => fireEvent.change(yards(), { target: { value } });
  const selectRunner = () => {
    const control = carrier();
    const option = within(control).getByRole("option", { name: /home running back/i });
    if (!(option instanceof HTMLOptionElement)) {
      throw new Error("Expected a native roster option for the ball carrier");
    }
    fireEvent.change(control, { target: { value: option.value } });
  };

  it("saves a roster rush, shows it in recent plays, and clears the draft", async () => {
    const savePlay = renderCapture();
    openRush();
    selectRunner();
    enterYards("6");
    await save();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ family: "rush", period: 1, ballCarrier: runner, yards: 6 }),
    );
    await waitFor(() => {
      const recent = screen.getByRole("list", { name: "Recent plays" });
      const row = within(recent).getByRole("listitem");
      expect(row.textContent).toMatch(/rush/i);
      expect(row.textContent).toMatch(/\b6\s*(yards|yds?)\b/i);
    });

    if (screen.queryByRole("spinbutton", { name: "Rushing yards" }) === null) {
      openRush();
    }
    expect(carrier()).toHaveProperty("value", "");
    expect(yards()).toHaveProperty("value", "");
  });

  it("saves an unresolved jersey number as unknown attribution", async () => {
    const savePlay = renderCapture();
    openRush();
    fireEvent.change(jersey(), { target: { value: "33" } });
    enterYards("4");
    await save();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        family: "rush",
        period: 1,
        ballCarrier: { kind: "unknown", observedJersey: 33 },
        yards: 4,
      }),
    );
  });

  it("identifies a missing carrier on the field and does not save", async () => {
    const savePlay = renderCapture();
    openRush();
    enterYards("4");
    await save();

    const invalidCarrier = screen.getByRole("combobox", {
      name: "Ball carrier",
      description: /choose|select|enter|required/i,
    });
    expect(invalidCarrier.getAttribute("aria-invalid")).toBe("true");
    expect(savePlay).not.toHaveBeenCalled();
  });

  it("identifies fractional yards on the field and does not save", async () => {
    const savePlay = renderCapture();
    openRush();
    selectRunner();
    enterYards("1.5");
    await save();

    const invalidYards = screen.getByRole("spinbutton", {
      name: "Rushing yards",
      description: /whole number|integer/i,
    });
    expect(invalidYards.getAttribute("aria-invalid")).toBe("true");
    expect(savePlay).not.toHaveBeenCalled();
  });

  it("saves a kneel-down for negative yards without a carrier", async () => {
    const savePlay = renderCapture();
    openRush();
    fireEvent.click(screen.getByRole("checkbox", { name: /kneel-down/i }));
    enterYards("-2");
    await save();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ family: "rush", period: 1, yards: -2, kneelDown: true }),
    );
    expect(savePlay.mock.calls[0]?.[0]).not.toHaveProperty("ballCarrier");
  });

  it("opens Rush with R and submits from the yards field with Enter", async () => {
    const savePlay = renderCapture();
    fireEvent.keyDown(document.body, { key: "r", code: "KeyR" });

    const control = carrier();
    expect(document.activeElement).toBe(control);

    // jsdom dispatches keys but does not perform native selection, tabbing, or text entry.
    fireEvent.keyDown(control, { key: "ArrowDown" });
    selectRunner();
    fireEvent.keyDown(control, { key: "Tab" });
    const yardsField = yards();
    yardsField.focus();
    fireEvent.keyDown(yardsField, { key: "7" });
    enterYards("7");

    await act(async () => {
      if (fireEvent.keyDown(yardsField, { key: "Enter" })) {
        // Emulate the browser's implicit form submission if the key was not handled.
        const form = yardsField.closest("form");
        if (form === null) {
          throw new Error("Expected the yards field to belong to a form for Enter submission");
        }
        form.requestSubmit();
      }
    });

    expect(savePlay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ family: "rush", period: 1, ballCarrier: runner, yards: 7 }),
    );
  });
});

describe("LiveCaptureScreen pass entry", () => {
  type PassDraft = Extract<PlayDraft, { family: "pass" }>;
  type Attribution = NonNullable<PassDraft["passer"]>;

  const identified = (playerId: string): Attribution => ({ kind: "identified", playerId });
  const quarterback = identified("home-7");
  const receiver81 = identified("home-81");
  const receiver85 = identified("home-85");

  const renderPass = () => {
    const service = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    const savePlay = vi.fn<CaptureService["savePlay"]>(service.savePlay);
    render(<LiveCaptureScreen game={ready} captureService={{ ...service, savePlay }} />);
    return savePlay;
  };

  const press = (name: string) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  const choose = (control: string | RegExp, option: RegExp) => {
    const select = screen.getByRole("combobox", { name: control });
    const match = within(select).getByRole("option", { name: option });
    if (!(match instanceof HTMLOptionElement)) {
      throw new Error(`Expected a native roster option for ${control}`);
    }
    fireEvent.change(select, { target: { value: match.value } });
  };
  const chooseOutcome = (name: "Complete" | "Incomplete") =>
    fireEvent.click(screen.getByRole("radio", { name }));
  const enterPassYards = (value: string) =>
    fireEvent.change(screen.getByRole("spinbutton", { name: "Passing yards" }), {
      target: { value },
    });
  const savedDraft = (savePlay: ReturnType<typeof renderPass>): unknown =>
    savePlay.mock.calls[0]?.[0];

  it("saves a complete pass and shows it in recent plays", async () => {
    const savePlay = renderPass();
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    chooseOutcome("Complete");
    choose("Passer", /home quarterback/i);
    choose("Receiver", /home receiver 81/i);
    enterPassYards("12");
    await press("Save play");

    const expected = {
      family: "pass",
      period: 1,
      outcome: "complete",
      passer: quarterback,
      receiver: receiver81,
      yards: 12,
    } satisfies PassDraft;
    expect(savePlay).toHaveBeenCalledExactlyOnceWith(expected);
    expect(JSON.parse(JSON.stringify(savedDraft(savePlay)))).toStrictEqual(expected);
    await waitFor(() => {
      const row = within(screen.getByRole("list", { name: "Recent plays" })).getByRole("listitem");
      expect(row.textContent).toMatch(/pass/i);
      expect(row.textContent).toMatch(/\b12\s*(yards|yds?)\b/i);
    });
  });

  it.each([
    { name: "without a target", target: undefined, switched: false },
    { name: "with a target", target: receiver85, switched: false },
    { name: "without a target after switching from Complete", target: undefined, switched: true },
    { name: "with a target after switching from Complete", target: receiver85, switched: true },
  ])(
    "saves an incomplete pass $name, omitting receiver and yards",
    async ({ target, switched }) => {
      const savePlay = renderPass();
      fireEvent.click(screen.getByRole("button", { name: "Pass" }));
      if (switched) {
        chooseOutcome("Complete");
        choose("Receiver", /home receiver 81/i);
        enterPassYards("9");
      }
      chooseOutcome("Incomplete");
      choose("Passer", /home quarterback/i);
      if (target !== undefined) {
        choose(/^target/i, /home receiver 85/i);
      }
      await press("Save play");

      const expected = {
        family: "pass",
        period: 1,
        outcome: "incomplete",
        passer: quarterback,
        ...(target === undefined ? {} : { target }),
      } satisfies PassDraft;
      expect(savePlay).toHaveBeenCalledExactlyOnceWith(expected);
      expect(JSON.parse(JSON.stringify(savedDraft(savePlay)))).toStrictEqual(expected);
      await waitFor(() => {
        const row = within(screen.getByRole("list", { name: "Recent plays" })).getByRole(
          "listitem",
        );
        expect(row.textContent).toMatch(/incomplete/i);
      });
    },
  );

  it("saves a spike as an incomplete pass without passer, target, or yards", async () => {
    const savePlay = renderPass();
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    chooseOutcome("Incomplete");
    fireEvent.click(screen.getByRole("checkbox", { name: "Spike" }));
    await press("Save play");

    expect(savePlay).toHaveBeenCalledExactlyOnceWith({
      family: "pass",
      period: 1,
      outcome: "incomplete",
      spike: true,
    } satisfies PassDraft);
  });

  it.each([
    {
      name: "a complete pass without a passer",
      outcome: "Complete" as const,
      passer: false,
      receiver: true,
      yards: "12",
      invalid: "Passer",
    },
    {
      name: "a complete pass without a receiver",
      outcome: "Complete" as const,
      passer: true,
      receiver: false,
      yards: "12",
      invalid: "Receiver",
    },
    {
      name: "an incomplete pass without a passer",
      outcome: "Incomplete" as const,
      passer: false,
      receiver: false,
      yards: "",
      invalid: "Passer",
    },
    {
      name: "a complete pass without yards",
      outcome: "Complete" as const,
      passer: true,
      receiver: true,
      yards: "",
      invalid: "Passing yards",
    },
    {
      name: "a complete pass with fractional yards",
      outcome: "Complete" as const,
      passer: true,
      receiver: true,
      yards: "1.5",
      invalid: "Passing yards",
    },
    {
      name: "a complete pass with yards beyond the field",
      outcome: "Complete" as const,
      passer: true,
      receiver: true,
      yards: "100",
      invalid: "Passing yards",
    },
  ])("rejects $name on the field and does not save", async (scenario) => {
    const savePlay = renderPass();
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    chooseOutcome(scenario.outcome);
    if (scenario.passer) {
      choose("Passer", /home quarterback/i);
    }
    if (scenario.receiver) {
      choose("Receiver", /home receiver 81/i);
    }
    if (scenario.yards !== "") {
      enterPassYards(scenario.yards);
    }
    await press("Save play");

    const field = screen.getByLabelText(scenario.invalid);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toMatch(/.+/);
    expect(savePlay).not.toHaveBeenCalled();
  });

  it("opens Pass with P and saves using only the keyboard", async () => {
    const savePlay = renderPass();
    fireEvent.keyDown(document.body, { key: "p", code: "KeyP" });

    const passer = screen.getByRole("combobox", { name: "Passer" });
    expect(document.activeElement).toBe(passer);

    // jsdom dispatches keys but does not perform native selection, tabbing, or text entry.
    fireEvent.keyDown(passer, { key: "ArrowDown" });
    choose("Passer", /home quarterback/i);
    fireEvent.keyDown(passer, { key: "Tab" });
    choose("Receiver", /home receiver 81/i);
    const yardsField = screen.getByRole("spinbutton", { name: "Passing yards" });
    yardsField.focus();
    fireEvent.keyDown(yardsField, { key: "8" });
    enterPassYards("8");

    await act(async () => {
      if (fireEvent.keyDown(yardsField, { key: "Enter" })) {
        // Emulate the browser's implicit form submission if the key was not handled.
        yardsField.closest("form")?.requestSubmit();
      }
    });

    expect(savePlay).toHaveBeenCalledExactlyOnceWith({
      family: "pass",
      period: 1,
      outcome: "complete",
      passer: quarterback,
      receiver: receiver81,
      yards: 8,
    } satisfies PassDraft);
  });

  it("saves the same draft for the same inputs on every run", async () => {
    const drafts: unknown[] = [];
    for (const _ of [1, 2]) {
      const savePlay = renderPass();
      fireEvent.click(screen.getByRole("button", { name: "Pass" }));
      chooseOutcome("Complete");
      choose("Passer", /home quarterback/i);
      choose("Receiver", /home receiver 81/i);
      enterPassYards("5");
      await press("Save play");
      drafts.push(savedDraft(savePlay));
      cleanup();
    }

    expect(drafts[1]).toStrictEqual(drafts[0]);
    expect(Object.isFrozen(ready)).toBe(true);
  });
});

describe("LiveCaptureScreen provisional statistics", () => {
  const renderGame = () => {
    const service = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    render(<LiveCaptureScreen game={ready} captureService={service} />);
    return service;
  };

  const pick = (label: string, optionText: RegExp) => {
    const select = screen.getByLabelText(label);
    if (!(select instanceof HTMLSelectElement)) {
      throw new Error(`Expected ${label} to be a native select`);
    }
    const option = Array.from(select.options).find((candidate) => optionText.test(candidate.text));
    if (option === undefined) {
      throw new Error(`Expected an option matching ${optionText} for ${label}`);
    }
    fireEvent.change(select, { target: { value: option.value } });
  };
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const submitPlay = () =>
    act(async () => {
      const button = screen.getByRole("button", { name: "Save play" });
      if (!(button instanceof HTMLButtonElement) || button.form === null) {
        throw new Error("Expected Save play to submit a form");
      }
      fireEvent.submit(button.form);
    });

  const saveRoster = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Rush" }));
    pick("Ball carrier", /home running back/i);
    fill("Rushing yards", "6");
    await submitPlay();
  };
  const saveCompletion = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    pick("Passer", /home quarterback/i);
    pick("Receiver", /home receiver 81/i);
    fill("Passing yards", "12");
    await submitPlay();
  };

  const textOf = (elements: readonly HTMLElement[]) =>
    elements.map((element) => element.textContent?.trim() ?? "");
  const headersOf = (name: string) =>
    textOf(within(screen.getByRole("table", { name })).getAllByRole("columnheader"));
  const rowsOf = (name: string) =>
    within(screen.getByRole("table", { name }))
      .getAllByRole("row")
      .filter((row) => row.querySelector("td") !== null)
      .map((row) => textOf(Array.from(row.querySelectorAll<HTMLElement>("th, td"))));
  const playRows = () =>
    textOf(within(screen.getByRole("list", { name: "Recent plays" })).getAllByRole("listitem"));

  const teamHeaders = ["Team", "Rushing", "Passing", "First downs", "Total offense"];
  const playerHeaders = ["Player", "Rushing", "Passing", "Receiving"];
  const awayTotals = ["Reference Away", "0 for 0", "0/0, 0", "0", "0"];
  const homeTeamPlayers = "Reference Home players";

  it("shows zero totals, the starting situation, and a no-plays state for an empty game", () => {
    renderGame();

    expect(headersOf("Team totals")).toStrictEqual(teamHeaders);
    expect(rowsOf("Team totals")).toStrictEqual([
      ["Reference Home", "0 for 0", "0/0, 0", "0", "0"],
      awayTotals,
    ]);
    const situation = screen.getByRole("region", { name: "Situation" });
    expect(descriptionOf(situation, labels.down)).toBe("1st & 10");
    expect(descriptionOf(situation, labels.ballOn)).toBe(`${homeName} 25`);
    expect(screen.getByText(/no plays recorded/i)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Recent plays" })).toBeNull();
    expect(screen.queryByText(/unresolved/i)).toBeNull();
  });

  it("updates team and player totals after each save, without reloading", async () => {
    const service = renderGame();

    await saveRoster();
    await waitFor(() => {
      expect(rowsOf("Team totals")).toStrictEqual([
        ["Reference Home", "1 for 6", "0/0, 0", "0", "6"],
        awayTotals,
      ]);
    });
    expect(headersOf(homeTeamPlayers)).toStrictEqual(playerHeaders);
    expect(rowsOf(homeTeamPlayers)).toStrictEqual([
      ["#22 Home running back", "1 for 6", "0/0, 0", "0 for 0"],
    ]);
    const situation = screen.getByRole("region", { name: "Situation" });
    expect(descriptionOf(situation, labels.down)).toBe("2nd & 4");
    expect(descriptionOf(situation, labels.ballOn)).toBe(`${homeName} 31`);

    await saveCompletion();
    await waitFor(() => {
      expect(rowsOf("Team totals")).toStrictEqual([
        ["Reference Home", "1 for 6", "1/1, 12", "1", "18"],
        awayTotals,
      ]);
    });
    expect(rowsOf(homeTeamPlayers)).toStrictEqual([
      ["#22 Home running back", "1 for 6", "0/0, 0", "0 for 0"],
      ["#7 Home quarterback", "0 for 0", "1/1, 12", "0 for 0"],
      ["#81 Home receiver 81", "0 for 0", "0/0, 0", "1 for 12"],
    ]);
    expect(descriptionOf(situation, labels.down)).toBe("1st & 10");
    expect(descriptionOf(situation, labels.ballOn)).toBe(`${homeName} 43`);

    const plays = playRows();
    expect(plays).toHaveLength(2);
    expect(plays[0]).toMatch(/rush/i);
    expect(plays[0]).toContain("#22 Home running back");
    expect(plays[0]).toContain("6 yards");
    expect(plays[1]).toMatch(/pass/i);
    expect(plays[1]).toContain("#7 Home quarterback");
    expect(plays[1]).toContain("#81 Home receiver 81");
    expect(plays[1]).toContain("12 yards");
    expect(screen.queryByText(/unresolved/i)).toBeNull();

    const projection = await service.getProjection();
    expect(projection.teamStats.home.totalOffenseYards).toBe(18);
    expect(projection.teamStats.home.firstDowns).toStrictEqual({ rushing: 0, passing: 1 });
  });

  it("keeps an unresolved rush and a kneel-down on separate lines with a visible issue", async () => {
    renderGame();

    fireEvent.click(screen.getByRole("button", { name: "Rush" }));
    fill("Unresolved jersey number", "33");
    fill("Rushing yards", "4");
    await submitPlay();
    fireEvent.click(screen.getByRole("button", { name: "Rush" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /kneel-down/i }));
    fill("Rushing yards", "-2");
    await submitPlay();

    await waitFor(() => {
      expect(rowsOf("Team totals")).toStrictEqual([
        ["Reference Home", "2 for 2", "0/0, 0", "0", "2"],
        awayTotals,
      ]);
    });
    expect(rowsOf(homeTeamPlayers)).toStrictEqual([
      ["Team", "1 for -2", "0/0, 0", "0 for 0"],
      ["Unresolved #33", "1 for 4", "0/0, 0", "0 for 0"],
    ]);
    const plays = playRows();
    expect(plays).toHaveLength(2);
    expect(plays[0]).toContain("#33");
    expect(plays[0]).toMatch(/unresolved/i);
    expect(plays[1]).toMatch(/kneel-down/i);
    expect(plays[1]).toContain("-2 yards");
    expect(plays[1]).not.toMatch(/unresolved/i);

    const issues = within(screen.getByRole("list", { name: "Issues" })).getAllByRole("listitem");
    expect(issues).toHaveLength(1);
    expect(issues[0]?.textContent).toMatch(/play 1/i);
    expect(issues[0]?.textContent).toMatch(/unresolved/i);
  });

  it("shows the same statistics for the same saves and leaves its inputs unchanged", async () => {
    const setupBefore = structuredClone(referenceGameSetup);
    const runs: string[][][] = [];
    for (const _ of [1, 2]) {
      const service = renderGame();
      await saveRoster();
      await saveCompletion();
      await waitFor(() => {
        expect(rowsOf("Team totals")[0]).toStrictEqual([
          "Reference Home",
          "1 for 6",
          "1/1, 12",
          "1",
          "18",
        ]);
      });
      const domain = calculateGame(
        { setup: referenceGameSetup, plays: await service.listPlays() },
        PROTOTYPE_RULESET,
      );
      expect(JSON.parse(JSON.stringify(domain))).toStrictEqual(domain);
      expect(domain.teamStats.home.rushing.yards + domain.teamStats.home.passing.yards).toBe(18);
      runs.push([...rowsOf("Team totals"), ...rowsOf(homeTeamPlayers)]);
      cleanup();
    }

    expect(runs[1]).toStrictEqual(runs[0]);
    expect(referenceGameSetup).toStrictEqual(setupBefore);
    expect(Object.isFrozen(ready)).toBe(true);
  });
});

describe("LiveCaptureScreen play entry after saving", () => {
  const renderScreen = () => {
    const service = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    const savePlay = vi.fn<CaptureService["savePlay"]>(service.savePlay);
    const captureService: CaptureService = { ...service, savePlay };
    const view = render(<LiveCaptureScreen game={ready} captureService={captureService} />);
    expect(view.container.querySelector("form")).toBeNull();
    return savePlay;
  };

  const choose = (label: string, optionText: RegExp) => {
    const select = screen.getByLabelText(label);
    const options = within(select).getAllByRole("option");
    const match = options.find((candidate) => optionText.test(candidate.textContent ?? ""));
    if (!(match instanceof HTMLOptionElement)) {
      throw new Error(`Expected an option matching ${optionText} for ${label}`);
    }
    fireEvent.change(select, { target: { value: match.value } });
  };
  const type = (label: string, value: string) => {
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value } });
    expect(field).toHaveProperty("value", value);
  };
  const submit = () =>
    act(async () => {
      const button = screen.getByRole("button", { name: "Save play" });
      if (!(button instanceof HTMLButtonElement) || button.form === null) {
        throw new Error("Expected Save play to belong to a form");
      }
      fireEvent.submit(button.form);
    });
  const openPlay = (name: "Rush" | "Pass") => fireEvent.click(screen.getByRole("button", { name }));

  const expectOnlyPlayButtons = () => {
    for (const name of ["Rush", "Pass"]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-expanded")).toBe("false");
    }
    for (const role of ["combobox", "spinbutton", "radio", "checkbox"] as const) {
      expect(screen.queryAllByRole(role)).toHaveLength(0);
    }
    expect(screen.queryByRole("button", { name: "Save play" })).toBeNull();
  };

  const rushSaves = [
    {
      name: "a roster rush",
      fill: () => {
        choose("Ball carrier", /home running back/i);
        type("Rushing yards", "6");
      },
    },
    {
      name: "an unresolved-jersey rush",
      fill: () => {
        type("Unresolved jersey number", "33");
        type("Rushing yards", "4");
      },
    },
    {
      name: "a kneel-down",
      fill: () => {
        fireEvent.click(screen.getByRole("checkbox", { name: /kneel-down/i }));
        type("Rushing yards", "-2");
      },
    },
  ];
  const passSaves = [
    {
      name: "a complete pass",
      fill: () => {
        choose("Passer", /home quarterback/i);
        choose("Receiver", /home receiver 81/i);
        type("Passing yards", "12");
      },
    },
    {
      name: "an incomplete pass",
      fill: () => {
        fireEvent.click(screen.getByRole("radio", { name: "Incomplete" }));
        choose("Passer", /home quarterback/i);
      },
    },
    {
      name: "a spike",
      fill: () => {
        fireEvent.click(screen.getByRole("radio", { name: "Incomplete" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "Spike" }));
      },
    },
  ];

  it("shows only the Rush and Pass buttons before any play is opened", () => {
    renderScreen();

    expectOnlyPlayButtons();
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it.each(rushSaves)(
    "closes the form and shows only the play buttons after $name",
    async (save) => {
      const savePlay = renderScreen();
      openPlay("Rush");
      save.fill();
      await submit();

      expect(savePlay).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.getByRole("list", { name: "Recent plays" })).toBeTruthy();
      });
      expectOnlyPlayButtons();
    },
  );

  it.each(passSaves)(
    "closes the form and shows only the play buttons after $name",
    async (save) => {
      const savePlay = renderScreen();
      openPlay("Pass");
      save.fill();
      await submit();

      expect(savePlay).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.getByRole("list", { name: "Recent plays" })).toBeTruthy();
      });
      expectOnlyPlayButtons();
    },
  );

  it("keeps the form open with its input and errors when the draft is invalid", async () => {
    const savePlay = renderScreen();
    openPlay("Rush");
    type("Rushing yards", "1.5");
    await submit();

    expect(savePlay).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Rush" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("Rushing yards")).toHaveProperty("value", "1.5");
    expect(screen.getByLabelText("Ball carrier").getAttribute("aria-invalid")).toBe("true");
  });

  it("opens an empty form again from either play button after a save", async () => {
    renderScreen();
    openPlay("Rush");
    choose("Ball carrier", /home running back/i);
    type("Rushing yards", "6");
    await submit();
    await waitFor(() => expectOnlyPlayButtons());

    openPlay("Pass");
    expect(screen.getByLabelText("Passer")).toHaveProperty("value", "");
    expect(screen.getByRole("radio", { name: "Complete" })).toHaveProperty("checked", true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Rush" }));
    });
    expect(screen.getByLabelText("Ball carrier")).toHaveProperty("value", "");
    expect(screen.getByLabelText("Rushing yards")).toHaveProperty("value", "");
  });

  it("closes the form after a keyboard save and reopens it with the shortcut", async () => {
    renderScreen();
    fireEvent.keyDown(document.body, { key: "p", code: "KeyP" });
    choose("Passer", /home quarterback/i);
    choose("Receiver", /home receiver 81/i);
    type("Passing yards", "8");
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText("Passing yards"), { key: "Enter" });
      screen.getByLabelText("Passing yards").closest("form")?.requestSubmit();
    });

    await waitFor(() => expectOnlyPlayButtons());
    fireEvent.keyDown(document.body, { key: "p", code: "KeyP" });
    expect(document.activeElement).toBe(screen.getByLabelText("Passer"));
    expect(screen.getByLabelText("Passer")).toHaveProperty("value", "");
  });
});

describe("LiveCaptureScreen unresolved pass participants", () => {
  type PassDraft = Extract<PlayDraft, { family: "pass" }>;

  const mount = () => {
    const service = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    const spy = vi.fn<CaptureService["savePlay"]>((draft) => service.savePlay(draft));
    render(<LiveCaptureScreen game={ready} captureService={{ ...service, savePlay: spy }} />);
    return spy;
  };

  const passerJersey = "Unresolved passer jersey number";
  const receiverJersey = "Unresolved receiver jersey number";
  const openPass = () => fireEvent.click(screen.getByRole("button", { name: "Pass" }));
  const selectPlayer = (label: string, text: string) => {
    const select = screen.getByLabelText(label);
    const option = within(select).getByRole("option", { name: new RegExp(text, "i") });
    if (!(option instanceof HTMLOptionElement)) {
      throw new Error(`Expected ${label} to list ${text} as a native option`);
    }
    fireEvent.change(select, { target: { value: option.value } });
  };
  const enter = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const savePass = async () => {
    await act(async () => {
      screen.getByRole("button", { name: "Save play" }).click();
    });
  };
  const follows = (first: HTMLElement, second: HTMLElement): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("places each unresolved jersey field directly below its player select", () => {
    mount();
    openPass();

    const chain = [
      screen.getByLabelText("Passer"),
      screen.getByLabelText(passerJersey),
      screen.getByLabelText("Receiver"),
      screen.getByLabelText(receiverJersey),
    ];
    chain.slice(1).forEach((field, index) => {
      expect(follows(chain[index] as HTMLElement, field)).toBe(true);
    });
    expect(screen.getByLabelText(passerJersey).getAttribute("type")).toBe("number");
    expect(screen.getByLabelText(receiverJersey).getAttribute("type")).toBe("number");
  });

  it("saves a complete pass with unresolved passer and receiver jerseys", async () => {
    const savePlay = mount();
    openPass();
    enter(passerJersey, "12");
    enter(receiverJersey, "88");
    enter("Passing yards", "9");
    await savePass();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith({
      family: "pass",
      period: 1,
      outcome: "complete",
      passer: { kind: "unknown", observedJersey: 12 },
      receiver: { kind: "unknown", observedJersey: 88 },
      yards: 9,
    } satisfies PassDraft);
  });

  it("saves a roster passer with an unresolved receiver", async () => {
    const savePlay = mount();
    openPass();
    selectPlayer("Passer", "home quarterback");
    enter(receiverJersey, "88");
    enter("Passing yards", "9");
    await savePass();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith({
      family: "pass",
      period: 1,
      outcome: "complete",
      passer: { kind: "identified", playerId: "home-7" },
      receiver: { kind: "unknown", observedJersey: 88 },
      yards: 9,
    } satisfies PassDraft);
  });

  it("saves an incomplete pass with an unresolved passer and no receiver field", async () => {
    const savePlay = mount();
    openPass();
    fireEvent.click(screen.getByRole("radio", { name: "Incomplete" }));
    expect(screen.queryByLabelText(receiverJersey)).toBeNull();
    enter(passerJersey, "12");
    await savePass();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith({
      family: "pass",
      period: 1,
      outcome: "incomplete",
      passer: { kind: "unknown", observedJersey: 12 },
    } satisfies PassDraft);
  });

  it("omits an unresolved receiver jersey after switching to an incomplete pass", async () => {
    const savePlay = mount();
    openPass();
    enter(receiverJersey, "88");
    enter("Passing yards", "9");
    fireEvent.click(screen.getByRole("radio", { name: "Incomplete" }));
    selectPlayer("Passer", "home quarterback");
    await savePass();

    expect(savePlay).toHaveBeenCalledExactlyOnceWith({
      family: "pass",
      period: 1,
      outcome: "incomplete",
      passer: { kind: "identified", playerId: "home-7" },
    } satisfies PassDraft);
  });

  it.each([
    { name: "passer", select: "Passer", jersey: passerJersey, text: "home quarterback" },
    { name: "receiver", select: "Receiver", jersey: receiverJersey, text: "home receiver 81" },
  ])("uses either the $name select or its jersey, never both", async (field) => {
    const savePlay = mount();
    openPass();
    selectPlayer(field.select, field.text);
    enter(field.jersey, "33");
    expect(screen.getByLabelText(field.select)).toHaveProperty("value", "");
    expect(screen.getByLabelText(field.jersey)).toHaveProperty("value", "33");

    selectPlayer(field.select, field.text);
    expect(screen.getByLabelText(field.jersey)).toHaveProperty("value", "");
    expect(savePlay).not.toHaveBeenCalled();
  });

  it.each([
    { jersey: passerJersey, other: "receiver", value: "-1", description: /zero or greater/i },
    { jersey: passerJersey, other: "receiver", value: "1.5", description: /whole number/i },
    { jersey: receiverJersey, other: "passer", value: "-1", description: /zero or greater/i },
    { jersey: receiverJersey, other: "passer", value: "1.5", description: /whole number/i },
  ])("rejects $value in $jersey on that field and does not save", async (scenario) => {
    const savePlay = mount();
    openPass();
    if (scenario.other === "passer") {
      selectPlayer("Passer", "home quarterback");
    } else {
      selectPlayer("Receiver", "home receiver 81");
    }
    enter(scenario.jersey, scenario.value);
    enter("Passing yards", "9");
    await savePass();

    const field = screen.getByLabelText(scenario.jersey);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field).toHaveProperty("value", scenario.value);
    const messageId = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(messageId)?.textContent).toMatch(scenario.description);
    expect(savePlay).not.toHaveBeenCalled();
  });

  it("shows an unresolved passer in recent plays, the players table, and the issues", async () => {
    mount();
    openPass();
    enter(passerJersey, "12");
    selectPlayer("Receiver", "home receiver 81");
    enter("Passing yards", "9");
    await savePass();

    await waitFor(() => {
      const plays = within(screen.getByRole("list", { name: "Recent plays" })).getAllByRole(
        "listitem",
      );
      expect(plays).toHaveLength(1);
      expect(plays[0]?.textContent).toContain("#12");
      expect(plays[0]?.textContent).toMatch(/unresolved/i);
    });
    const players = within(screen.getByRole("table", { name: "Reference Home players" }));
    const rows = players
      .getAllByRole("row")
      .filter((row) => row.querySelector("td") !== null)
      .map((row) => Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent));
    expect(rows).toStrictEqual([
      ["#81 Home receiver 81", "0 for 0", "0/0, 0", "1 for 9"],
      ["Unresolved #12", "0 for 0", "1/1, 9", "0 for 0"],
    ]);
    const issues = within(screen.getByRole("list", { name: "Issues" })).getAllByRole("listitem");
    expect(issues).toHaveLength(1);
    expect(issues[0]?.textContent).toMatch(/play 1.*unresolved/i);
  });
});
