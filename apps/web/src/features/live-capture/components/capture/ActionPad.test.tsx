import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { Dialog } from "../../../../shared/components/Dialog";
import { ActionPad } from "./ActionPad";
import type { PlayChoice } from "./ActionPad";

const MAIN = ["Rush", "Complete", "Incomplete", "More"];
const MORE = ["Kneel-down", "Spike", "Back"];

const renderPad = (selected?: PlayChoice) => {
  const onSelect = vi.fn<(choice: PlayChoice) => void>();
  render(
    <>
      <ActionPad onSelect={onSelect} {...(selected === undefined ? {} : { selected })} />
      <label>
        Note
        <input />
      </label>
    </>,
  );
  return onSelect;
};

const pad = (): HTMLElement => screen.getByRole("group", { name: "Plays" });
const button = (name: string): HTMLElement => within(pad()).getByRole("button", { name });
const buttonNames = (): (string | null)[] =>
  within(pad())
    .getAllByRole("button")
    .map((element) => element.textContent);
const press = (key: string, target: Element = document.body, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(target, { key, ...init });

afterEach(cleanup);

describe("ActionPad", () => {
  it("offers the frequent plays and the less frequent markers", () => {
    expectTypeOf<PlayChoice>().toEqualTypeOf<
      "rush" | "complete" | "incomplete" | "kneelDown" | "spike"
    >();
    expectTypeOf(ActionPad).parameter(0).toEqualTypeOf<{
      readonly selected?: PlayChoice;
      readonly onSelect: (choice: PlayChoice) => void;
    }>();
  });

  it("shows Rush, Complete, Incomplete, and More as native buttons", () => {
    renderPad();

    expect(buttonNames()).toStrictEqual(MAIN);
    for (const element of within(pad()).getAllByRole("button")) {
      expect(element.tagName).toBe("BUTTON");
    }
  });

  it.each<{ name: string; choice: PlayChoice }>([
    { name: "Rush", choice: "rush" },
    { name: "Complete", choice: "complete" },
    { name: "Incomplete", choice: "incomplete" },
  ])("selects $choice when $name is tapped", ({ name, choice }) => {
    const onSelect = renderPad();

    fireEvent.click(button(name));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(choice);
  });

  it("marks only the selected play as pressed", () => {
    renderPad("complete");

    expect(button("Rush").getAttribute("aria-pressed")).toBe("false");
    expect(button("Complete").getAttribute("aria-pressed")).toBe("true");
    expect(button("Incomplete").getAttribute("aria-pressed")).toBe("false");
    expect(button("More").hasAttribute("aria-pressed")).toBe(false);
  });

  describe("More", () => {
    it("shows Kneel-down, Spike, and Back in the same zone and focuses the first", () => {
      const onSelect = renderPad();

      fireEvent.click(button("More"));

      expect(buttonNames()).toStrictEqual(MORE);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(button("Kneel-down"));
      expect(onSelect).not.toHaveBeenCalled();
    });

    it.each<{ name: string; choice: PlayChoice }>([
      { name: "Kneel-down", choice: "kneelDown" },
      { name: "Spike", choice: "spike" },
    ])("selects $choice", ({ name, choice }) => {
      const onSelect = renderPad();
      fireEvent.click(button("More"));

      fireEvent.click(button(name));

      expect(onSelect).toHaveBeenCalledExactlyOnceWith(choice);
    });

    it("marks the selected marker as pressed", () => {
      renderPad("spike");
      fireEvent.click(button("More"));

      expect(button("Kneel-down").getAttribute("aria-pressed")).toBe("false");
      expect(button("Spike").getAttribute("aria-pressed")).toBe("true");
    });

    it("returns to the frequent plays with Back and focuses More", () => {
      renderPad();
      fireEvent.click(button("More"));

      fireEvent.click(button("Back"));

      expect(buttonNames()).toStrictEqual(MAIN);
      expect(document.activeElement).toBe(button("More"));
    });
  });

  describe("keyboard shortcuts", () => {
    it.each<{ key: string; choice: PlayChoice }>([
      { key: "r", choice: "rush" },
      { key: "C", choice: "complete" },
      { key: "i", choice: "incomplete" },
    ])("selects $choice with $key", ({ key, choice }) => {
      const onSelect = renderPad();

      press(key);

      expect(onSelect).toHaveBeenCalledExactlyOnceWith(choice);
    });

    it("still selects a frequent play while More is shown", () => {
      const onSelect = renderPad();
      fireEvent.click(button("More"));

      press("r");

      expect(onSelect).toHaveBeenCalledExactlyOnceWith("rush");
    });

    it("shows the frequent plays again, with the chosen one pressed and More focused", () => {
      const SelectingPad = () => {
        const [selected, setSelected] = useState<PlayChoice>();
        return (
          <ActionPad onSelect={setSelected} {...(selected === undefined ? {} : { selected })} />
        );
      };
      render(<SelectingPad />);
      fireEvent.click(button("More"));

      press("r", document.activeElement ?? document.body);

      expect(buttonNames()).toStrictEqual(MAIN);
      expect(button("Rush").getAttribute("aria-pressed")).toBe("true");
      expect(document.activeElement).toBe(button("More"));
    });

    it("ignores the keys while a dialog is open over the pad", async () => {
      const onSelect = vi.fn<(choice: PlayChoice) => void>();
      render(
        <>
          <ActionPad onSelect={onSelect} />
          <Dialog title="All players" open onClose={vi.fn<() => void>()}>
            <button type="button">Inside</button>
          </Dialog>
        </>,
      );
      const inside = await screen.findByRole("button", { name: "Inside" });
      inside.focus();
      await waitFor(() => expect(document.activeElement).toBe(inside));

      press("r", inside);
      press("c", inside);

      expect(onSelect).not.toHaveBeenCalled();
    });

    it("announces the shortcuts on their buttons", () => {
      renderPad();

      expect(button("Rush").getAttribute("aria-keyshortcuts")).toBe("R");
      expect(button("Complete").getAttribute("aria-keyshortcuts")).toBe("C");
      expect(button("Incomplete").getAttribute("aria-keyshortcuts")).toBe("I");
    });

    it("ignores the keys while typing in a field", () => {
      const onSelect = renderPad();

      press("r", screen.getByRole("textbox", { name: "Note" }));

      expect(onSelect).not.toHaveBeenCalled();
    });

    it("ignores the keys with a modifier", () => {
      const onSelect = renderPad();

      press("r", document.body, { ctrlKey: true });
      press("c", document.body, { metaKey: true });

      expect(onSelect).not.toHaveBeenCalled();
    });
  });
});
