import type { ContractIssue } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LoadedGame } from "../game-package/load-game";
import { labels } from "../i18n/labels";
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
