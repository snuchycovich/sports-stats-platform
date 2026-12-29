import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOCAL_DATABASE = "statika-capture";

/** Sets the system contrast preference; jsdom has no `matchMedia` of its own. */
const systemPrefersMoreContrast = (matches: boolean): void => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches && query === "(prefers-contrast: more)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
};

/** Loads the app as a fresh page would: module state and the root attribute start over. */
const openPage = async (): Promise<void> => {
  cleanup();
  vi.resetModules();
  delete document.documentElement.dataset["contrast"];
  const { App } = await import("./app");
  render(<App />);
};

const contrastButton = (): HTMLElement =>
  within(screen.getByRole("banner")).getByRole("button", { name: "High contrast" });

/** What the button announces, and whether the page uses the high-contrast tokens. */
const contrastState = () => ({
  pressed: contrastButton().getAttribute("aria-pressed"),
  highContrast: document.documentElement.dataset["contrast"] === "high",
});

const ON = { pressed: "true", highContrast: true };
const OFF = { pressed: "false", highContrast: false };

beforeEach(() => {
  localStorage.clear();
  window.history.pushState({}, "", "/");
  systemPrefersMoreContrast(false);
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset["contrast"];
  await Dexie.delete(LOCAL_DATABASE);
});

describe("the high-contrast control", () => {
  it("is off by default and switches the whole page on and off", async () => {
    await openPage();
    expect(contrastState()).toStrictEqual(OFF);

    fireEvent.click(contrastButton());
    expect(contrastState()).toStrictEqual(ON);

    fireEvent.click(contrastButton());
    expect(contrastState()).toStrictEqual(OFF);
  });

  it("hides its icon from assistive technology and keeps its visible text", async () => {
    await openPage();

    const button = contrastButton();
    expect(button.textContent).toBe("High contrast");
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("starts from the system preference until the operator chooses", async () => {
    systemPrefersMoreContrast(true);

    await openPage();

    expect(contrastState()).toStrictEqual(ON);
  });

  it.each([
    { choice: "on", system: false, expected: ON },
    { choice: "off", system: true, expected: OFF },
  ])("keeps the choice $choice over the system preference", async ({ system, expected }) => {
    systemPrefersMoreContrast(system);
    await openPage();
    fireEvent.click(contrastButton());

    await openPage();

    expect(contrastState()).toStrictEqual(expected);
  });
});
