import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Tabs } from "./Tabs";

const renderTabs = () =>
  render(
    <Tabs
      label="Play filters"
      tabs={[
        { value: "all", label: "All", content: <p>Every play</p> },
        { value: "to-complete", label: "To complete", content: <p>Plays to complete</p> },
        { value: "conflicts", label: "Conflicts", content: <p>Plays in conflict</p> },
      ]}
    />,
  );

const tab = (name: string): HTMLElement => screen.getByRole("tab", { name });

const expectSelected = async (name: string, content: string): Promise<void> => {
  await waitFor(() => expect(tab(name).getAttribute("aria-selected")).toBe("true"));
  expect(
    screen.getAllByRole("tab").filter((item) => item.getAttribute("aria-selected") === "true"),
  ).toStrictEqual([tab(name)]);
  // Only the selected panel is shown, and it is named by its tab.
  expect(screen.getAllByRole("tabpanel")).toStrictEqual([screen.getByRole("tabpanel", { name })]);
  expect(screen.getByRole("tabpanel").textContent).toBe(content);
};

afterEach(cleanup);

describe("Tabs", () => {
  it("is a named list of tabs with the first one selected", async () => {
    renderTabs();

    expect(screen.getByRole("tablist", { name: "Play filters" })).toBeTruthy();
    expect(screen.getAllByRole("tab").map((item) => item.textContent)).toStrictEqual([
      "All",
      "To complete",
      "Conflicts",
    ]);
    await expectSelected("All", "Every play");
  });

  it("links each selected tab to its panel", async () => {
    renderTabs();

    fireEvent.click(tab("Conflicts"));

    await expectSelected("Conflicts", "Plays in conflict");
    expect(tab("Conflicts").getAttribute("aria-controls")).toBe(screen.getByRole("tabpanel").id);
  });

  it.each([
    { key: "ArrowRight", from: "All", to: "To complete", content: "Plays to complete" },
    { key: "ArrowLeft", from: "To complete", to: "All", content: "Every play" },
    { key: "ArrowRight", from: "Conflicts", to: "All", content: "Every play" },
    { key: "End", from: "All", to: "Conflicts", content: "Plays in conflict" },
    { key: "Home", from: "Conflicts", to: "All", content: "Every play" },
  ])("moves from $from to $to with $key", async ({ key, from, to, content }) => {
    renderTabs();
    fireEvent.click(tab(from));
    tab(from).focus();

    fireEvent.keyDown(tab(from), { key });

    await expectSelected(to, content);
    expect(document.activeElement).toBe(tab(to));
  });

  it("is a single stop in the tab order", async () => {
    renderTabs();
    fireEvent.click(tab("To complete"));
    await expectSelected("To complete", "Plays to complete");

    expect(screen.getAllByRole("tab").filter((item) => item.tabIndex === 0)).toStrictEqual([
      tab("To complete"),
    ]);
  });

  it("reserves the touch target of each tab", () => {
    renderTabs();

    for (const item of screen.getAllByRole("tab")) {
      expect([...item.classList]).toEqual(expect.arrayContaining(["min-h-touch", "min-w-touch"]));
    }
  });
});
