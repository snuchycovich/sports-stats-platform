import type { PlayerAttribution, PlayerSuggestion, RosterEntry } from "@stats/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { PlayerPicker } from "./PlayerPicker";

const roster: readonly RosterEntry[] = [
  { playerId: "qb7", jerseyNumber: 7, displayName: "Rivas", playingPosition: "QB" },
  { playerId: "rb22", jerseyNumber: 22, displayName: "Mora", playingPosition: "RB" },
  { playerId: "x40", jerseyNumber: 40 },
  { playerId: "wr81", jerseyNumber: 81, displayName: "Soto", playingPosition: "WR" },
  { playerId: "wr84", jerseyNumber: 84, displayName: "Vega", playingPosition: "WR" },
  { playerId: "te88", jerseyNumber: 88, displayName: "Pena", playingPosition: "TE" },
  { playerId: "x9", jerseyNumber: 9, displayName: "Luna" },
];

const identified = (playerId: string): PlayerSuggestion => ({ kind: "identified", playerId });

const suggestions: readonly PlayerSuggestion[] = [
  identified("wr81"),
  { kind: "unresolved", observedJersey: 33 },
  identified("te88"),
  identified("rb22"),
];

const renderPicker = (value?: PlayerAttribution, onField?: readonly string[]) => {
  const onChange = vi.fn<(attribution: PlayerAttribution) => void>();
  render(
    <PlayerPicker
      label="Receiver"
      roster={roster}
      suggestions={suggestions}
      onChange={onChange}
      {...(value === undefined ? {} : { value })}
      {...(onField === undefined ? {} : { onField })}
    />,
  );
  return onChange;
};

const picker = (): HTMLElement => screen.getByRole("group", { name: "Receiver" });
const jerseyField = (): HTMLInputElement =>
  within(picker()).getByRole("textbox", { name: "Jersey number" });
const button = (name: string): HTMLElement => within(picker()).getByRole("button", { name });
const players = (): (string | null)[] =>
  within(within(picker()).getByRole("list", { name: "Players" }))
    .getAllByRole("button")
    .map((element) => element.textContent);
const type = (...keys: string[]) => {
  for (const key of keys) {
    fireEvent.keyDown(jerseyField(), { key });
  }
};

afterEach(cleanup);

describe("PlayerPicker", () => {
  it("fills one player slot from the roster and the suggestions", () => {
    expectTypeOf(PlayerPicker).parameter(0).toEqualTypeOf<{
      readonly label: string;
      readonly roster: readonly RosterEntry[];
      readonly suggestions: readonly PlayerSuggestion[];
      readonly value?: PlayerAttribution;
      readonly onChange: (attribution: PlayerAttribution) => void;
      /** Players known to be on the field; the domain has no lineup yet. */
      readonly onField?: readonly string[];
    }>();
  });

  it("shows its slot name, which also names the group", () => {
    renderPicker();

    const name = within(picker()).getByText("Receiver", { exact: true });
    expect(picker().getAttribute("aria-labelledby")).toBe(name.id);
  });

  it("marks every list as a list, which Safari drops from lists without markers", async () => {
    renderPicker(undefined, ["qb7"]);
    // The open dialog hides the rest of the page, so the picker lists are read first.
    const pickerLists = Array.from(picker().querySelectorAll("ul"));
    fireEvent.click(button("All players"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeNull());

    const lists = [
      ...pickerLists,
      ...Array.from(screen.getByRole("dialog").querySelectorAll("ul")),
    ];
    expect(lists).toHaveLength(3);
    for (const list of lists) {
      expect(list.getAttribute("role")).toBe("list");
    }
  });

  describe("suggestions", () => {
    it("shows the suggested players in the given order, with number, name, and position", () => {
      renderPicker();

      expect(players()).toStrictEqual([
        "#81 Soto WR",
        "#33 unresolved",
        "#88 Pena TE",
        "#22 Mora RB",
      ]);
    });

    it("selects a suggested player with a tap", () => {
      const onChange = renderPicker();

      fireEvent.click(button("#81 Soto WR"));

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "wr81" });
    });

    it("selects a suggested unresolved number as an unknown player with that jersey", () => {
      const onChange = renderPicker();

      fireEvent.click(button("#33 unresolved"));

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "unknown", observedJersey: 33 });
    });

    it.each<{ value: PlayerAttribution; pressed: string }>([
      { value: { kind: "identified", playerId: "te88" }, pressed: "#88 Pena TE" },
      { value: { kind: "unknown", observedJersey: 33 }, pressed: "#33 unresolved" },
    ])("marks only the current player as pressed ($pressed)", ({ value, pressed }) => {
      renderPicker(value);

      const states = within(within(picker()).getByRole("list", { name: "Players" }))
        .getAllByRole("button")
        .map((element) => [element.textContent, element.getAttribute("aria-pressed")]);
      expect(states.filter(([, state]) => state === "true")).toStrictEqual([[pressed, "true"]]);
      expect(states.every(([, state]) => state === "true" || state === "false")).toBe(true);
    });

    it.each<{ value: PlayerAttribution; shown: string }>([
      { value: { kind: "identified", playerId: "x40" }, shown: "#40" },
      { value: { kind: "unknown", observedJersey: 55 }, shown: "#55 unresolved" },
    ])("shows the current player first when it is not suggested ($shown)", ({ value, shown }) => {
      renderPicker(value);

      expect(players()).toStrictEqual([
        shown,
        "#81 Soto WR",
        "#33 unresolved",
        "#88 Pena TE",
        "#22 Mora RB",
      ]);
      expect(button(shown).getAttribute("aria-pressed")).toBe("true");
    });

    it("uses only native buttons, so the keyboard reaches every player", () => {
      renderPicker();

      for (const element of within(picker()).getAllByRole("button")) {
        expect(element.tagName).toBe("BUTTON");
      }
    });
  });

  describe("jersey number", () => {
    it("is a labelled field that never opens the device keyboard", () => {
      renderPicker();

      expect(jerseyField().value).toBe("");
      expect(jerseyField().inputMode).toBe("none");
    });

    it("filters the players by the digits typed, suggestions first, then the roster", () => {
      const onChange = renderPicker();

      type("8");

      expect(jerseyField().value).toBe("8");
      expect(players()).toStrictEqual(["#81 Soto WR", "#88 Pena TE", "#84 Vega WR"]);
      expect(onChange).not.toHaveBeenCalled();
    });

    it("takes digits from the keypad as from the keyboard", () => {
      renderPicker();

      fireEvent.click(button("4"));

      expect(jerseyField().value).toBe("4");
      expect(players()).toStrictEqual(["#40"]);
    });

    it("deletes the last digit with Backspace or the keypad", () => {
      renderPicker();

      // 55 is not on the roster, so it is not selected at once.
      type("5", "5", "Backspace");
      expect(jerseyField().value).toBe("5");
      fireEvent.click(button("Delete digit"));
      expect(jerseyField().value).toBe("");
      expect(players()).toHaveLength(suggestions.length);
    });

    it("selects at once two digits that match the roster, then clears the number", () => {
      const onChange = renderPicker();

      type("8", "4");

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "wr84" });
      expect(jerseyField().value).toBe("");
    });

    it("selects at once two digits tapped on the keypad", () => {
      const onChange = renderPicker();

      fireEvent.click(button("8"));
      fireEvent.click(button("4"));

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "wr84" });
      expect(jerseyField().value).toBe("");
    });

    it("reads a leading zero as the number without it", () => {
      const onChange = renderPicker();

      type("0");
      expect(jerseyField().value).toBe("0");
      type("7");
      expect(jerseyField().value).toBe("7");
      expect(players()).toStrictEqual(["#7 Rivas QB"]);
      expect(within(picker()).queryByRole("button", { name: /^Use #/ })).toBeNull();

      type("Enter");
      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "qb7" });
    });

    it("waits for Enter or a tap after one digit, even when it matches the roster", () => {
      const onChange = renderPicker();

      type("9");
      expect(onChange).not.toHaveBeenCalled();
      expect(players()).toStrictEqual(["#9 Luna"]);

      type("Enter");
      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "x9" });
      expect(jerseyField().value).toBe("");
    });

    it("selects a filtered player with a tap", () => {
      const onChange = renderPicker();
      type("7");

      fireEvent.click(button("#7 Rivas QB"));

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "qb7" });
    });

    it("offers a number that is not on the roster as unresolved", () => {
      const onChange = renderPicker();

      type("5", "5");
      expect(onChange).not.toHaveBeenCalled();
      fireEvent.click(button("Use #55, unresolved"));

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "unknown", observedJersey: 55 });
      expect(jerseyField().value).toBe("");
    });

    it.each([
      { keys: ["5", "5"], name: "Use #55, unresolved" },
      { keys: ["7"], name: "#7 Rivas QB" },
    ])(
      "returns the focus to the jersey number when $name disappears after the choice",
      ({ keys, name }) => {
        renderPicker();
        type(...keys);
        button(name).focus();

        fireEvent.click(button(name));

        expect(document.activeElement).toBe(jerseyField());
      },
    );

    it("uses an unresolved number with Enter", () => {
      const onChange = renderPicker();

      type("5", "5", "Enter");

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "unknown", observedJersey: 55 });
    });

    it("does not offer an unresolved number while the field is empty", () => {
      const onChange = renderPicker();

      expect(within(picker()).queryByRole("button", { name: /^Use #/ })).toBeNull();
      type("Enter");
      expect(onChange).not.toHaveBeenCalled();
    });

    it("accepts at most two digits and ignores other keys", () => {
      renderPicker();

      type("5", "5", "1", "a", "-");

      expect(jerseyField().value).toBe("55");
    });
  });

  it("does not offer a typed number that is already suggested as unresolved twice", () => {
    const onChange = renderPicker();

    type("3", "3");

    expect(players()).toStrictEqual(["#33 unresolved"]);
    expect(within(picker()).queryByRole("button", { name: "Use #33, unresolved" })).toBeNull();
    type("Enter");
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "unknown", observedJersey: 33 });
  });

  describe("all players", () => {
    const allPlayers = (): HTMLElement => screen.getByRole("dialog", { name: "All players" });
    const opener = (): HTMLElement => button("All players");
    const openAll = async (): Promise<void> => {
      opener().focus();
      fireEvent.click(opener());
      await waitFor(() => expect(allPlayers().contains(document.activeElement)).toBe(true));
    };
    const rosterButtons = (): (string | null)[] =>
      within(within(allPlayers()).getByRole("list", { name: "Roster" }))
        .getAllByRole("button")
        .map((element) => element.textContent);

    it("is closed until All players is chosen", () => {
      renderPicker();

      expect(opener().tagName).toBe("BUTTON");
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("lists the whole roster by jersey number", async () => {
      renderPicker();

      await openAll();

      expect(rosterButtons()).toStrictEqual([
        "#7 Rivas QB",
        "#9 Luna",
        "#22 Mora RB",
        "#40",
        "#81 Soto WR",
        "#84 Vega WR",
        "#88 Pena TE",
      ]);
    });

    it.each([
      { search: "vega", shown: ["#84 Vega WR"] },
      { search: "MO", shown: ["#22 Mora RB"] },
      { search: "8", shown: ["#81 Soto WR", "#84 Vega WR", "#88 Pena TE"] },
      { search: "4", shown: ["#40"] },
    ])("searches by name or jersey number ($search)", async ({ search, shown }) => {
      renderPicker();
      await openAll();

      fireEvent.change(within(allPlayers()).getByRole("textbox", { name: "Search players" }), {
        target: { value: search },
      });

      expect(rosterButtons()).toStrictEqual(shown);
    });

    it.each(["munoz", "MUÑOZ", "Muñoz"])(
      "ignores accents and case when searching names (%s)",
      async (search) => {
        render(
          <PlayerPicker
            label="Receiver"
            roster={[...roster, { playerId: "rb3", jerseyNumber: 3, displayName: "Muñoz" }]}
            suggestions={[]}
            onChange={vi.fn<(attribution: PlayerAttribution) => void>()}
          />,
        );
        await openAll();

        fireEvent.change(within(allPlayers()).getByRole("textbox", { name: "Search players" }), {
          target: { value: search },
        });

        expect(rosterButtons()).toStrictEqual(["#3 Muñoz"]);
      },
    );

    it("selects a player and closes", async () => {
      const onChange = renderPicker();
      await openAll();

      fireEvent.click(within(allPlayers()).getByRole("button", { name: "#9 Luna" }));

      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "x9" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("closes with Escape without a choice and returns the focus to All players", async () => {
      const onChange = renderPicker();
      await openAll();

      fireEvent.keyDown(allPlayers(), { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(opener()));
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe("on-field players", () => {
    const onFieldList = (): HTMLElement | null =>
      within(picker()).queryByRole("list", { name: "On field" });

    it("are not shown when the caller does not know them", () => {
      renderPicker();

      expect(onFieldList()).toBeNull();
    });

    it("are shown by jersey number when given, and can be selected", () => {
      const onChange = renderPicker({ kind: "identified", playerId: "rb22" }, [
        "wr84",
        "rb22",
        "qb7",
      ]);

      const list = onFieldList();
      expect(list).not.toBeNull();
      const buttons = within(list as HTMLElement).getAllByRole("button");
      expect(buttons.map((element) => element.textContent)).toStrictEqual([
        "#7 Rivas QB",
        "#22 Mora RB",
        "#84 Vega WR",
      ]);
      expect(buttons.map((element) => element.getAttribute("aria-pressed"))).toStrictEqual([
        "false",
        "true",
        "false",
      ]);

      fireEvent.click(buttons[2] as HTMLElement);
      expect(onChange).toHaveBeenCalledExactlyOnceWith({ kind: "identified", playerId: "wr84" });
    });

    it("are named by a visible title", () => {
      renderPicker(undefined, ["qb7"]);

      const title = within(picker()).getByText("On field", { exact: true });
      expect(onFieldList()?.getAttribute("aria-labelledby")).toBe(title.id);
    });

    it("ignore player IDs that are not on the roster", () => {
      renderPicker(undefined, ["gone", "qb7"]);

      const list = onFieldList() as HTMLElement;
      expect(
        within(list)
          .getAllByRole("button")
          .map((element) => element.textContent),
      ).toStrictEqual(["#7 Rivas QB"]);
    });
  });
});
