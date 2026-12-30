import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { Keypad } from "./Keypad";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

const renderKeypad = (props: { value: string; allowSign?: boolean; disabled?: boolean }) => {
  const onChange = vi.fn<(value: string) => void>();
  render(<Keypad onChange={onChange} {...props} />);
  return onChange;
};

const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(cleanup);

describe("Keypad", () => {
  it("is controlled by a text value", () => {
    expectTypeOf(Keypad).parameter(0).toEqualTypeOf<{
      readonly value: string;
      readonly onChange: (value: string) => void;
      readonly allowSign?: boolean;
      readonly disabled?: boolean;
    }>();
  });

  it("has a button for every digit and one to delete", () => {
    renderKeypad({ value: "" });

    for (const digit of DIGITS) {
      expect(screen.getByRole("button", { name: digit })).toBeDefined();
    }
    expect(screen.getByRole("button", { name: "Delete digit" })).toBeDefined();
  });

  it.each([
    { value: "", digit: "7", next: "7" },
    { value: "1", digit: "2", next: "12" },
    { value: "-", digit: "4", next: "-4" },
  ])("appends $digit to '$value'", ({ value, digit, next }) => {
    const onChange = renderKeypad({ value });

    tap(digit);

    expect(onChange).toHaveBeenLastCalledWith(next);
  });

  it.each([
    { value: "12", next: "1" },
    { value: "-4", next: "" },
    { value: "", next: "" },
  ])("deletes the last digit of '$value'", ({ value, next }) => {
    const onChange = renderKeypad({ value });

    tap("Delete digit");

    expect(onChange).toHaveBeenLastCalledWith(next);
  });

  it("has no sign button unless the sign is allowed", () => {
    renderKeypad({ value: "" });

    expect(screen.queryByRole("button", { name: "Change sign" })).toBeNull();
  });

  it.each([
    { value: "", next: "-" },
    { value: "12", next: "-12" },
    { value: "-12", next: "12" },
  ])("changes the sign of '$value' when allowed", ({ value, next }) => {
    const onChange = renderKeypad({ value, allowSign: true });

    tap("Change sign");

    expect(onChange).toHaveBeenLastCalledWith(next);
  });

  it("works with the keyboard, since every key is a native button", () => {
    renderKeypad({ value: "", allowSign: true });

    for (const button of screen.getAllByRole("button")) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.getAttribute("type")).toBe("button");
    }
  });

  it("keeps every key in place but inactive when disabled", () => {
    const onChange = renderKeypad({ value: "1", allowSign: true, disabled: true });

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(DIGITS.length + 2);
    expect(buttons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    tap("5");
    expect(onChange).not.toHaveBeenCalled();
  });
});
