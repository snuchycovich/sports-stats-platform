import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { YardsInput } from "./YardsInput";

const renderYards = (props: { value: string; disabled?: boolean }) => {
  const onChange = vi.fn<(value: string) => void>();
  const onSubmit = vi.fn<() => void>();
  render(<YardsInput onChange={onChange} onSubmit={onSubmit} {...props} />);
  return { onChange, onSubmit };
};

const field = (): HTMLInputElement => screen.getByRole("textbox", { name: "Yards" });
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(cleanup);

describe("YardsInput", () => {
  it("is controlled by a text value", () => {
    expectTypeOf(YardsInput).parameter(0).toEqualTypeOf<{
      readonly value: string;
      readonly onChange: (value: string) => void;
      readonly onSubmit?: () => void;
      readonly disabled?: boolean;
    }>();
  });

  it("shows the value in a labelled field that never opens the device keyboard", () => {
    renderYards({ value: "-3" });

    expect(field().value).toBe("-3");
    expect(field().inputMode).toBe("none");
  });

  describe("touch", () => {
    it("enters digits and a loss with the keypad", () => {
      const { onChange } = renderYards({ value: "1" });

      tap("2");
      expect(onChange).toHaveBeenLastCalledWith("12");
      tap("Change sign");
      expect(onChange).toHaveBeenLastCalledWith("-1");
      tap("Delete digit");
      expect(onChange).toHaveBeenLastCalledWith("");
    });

    it("builds a value from taps in a row", () => {
      const onSubmit = vi.fn<() => void>();
      const EnteredYards = () => {
        const [value, setValue] = useState("");
        return <YardsInput value={value} onChange={setValue} onSubmit={onSubmit} />;
      };
      render(<EnteredYards />);

      tap("1");
      tap("2");
      expect(field().value).toBe("12");
      tap("Change sign");
      expect(field().value).toBe("-12");
      tap("Delete digit");
      expect(field().value).toBe("-1");
      tap("Delete digit");
      expect(field().value).toBe("");
    });

    it.each([
      { value: "", quick: "10", next: "10" },
      { value: "7", quick: "15", next: "15" },
      { value: "-", quick: "20", next: "-20" },
      { value: "-4", quick: "25", next: "-25" },
    ])(
      "replaces '$value' with the quick value $quick, keeping a loss",
      ({ value, quick, next }) => {
        const { onChange } = renderYards({ value });

        tap(`${quick} yards`);

        expect(onChange).toHaveBeenLastCalledWith(next);
      },
    );
  });

  describe("keyboard", () => {
    it.each([
      { value: "1", key: "2", next: "12" },
      { value: "", key: "-", next: "-" },
      { value: "-12", key: "-", next: "12" },
      { value: "12", key: "Backspace", next: "1" },
    ])("turns $key on '$value' into '$next'", ({ value, key, next }) => {
      const { onChange } = renderYards({ value });

      fireEvent.keyDown(field(), { key });

      expect(onChange).toHaveBeenLastCalledWith(next);
    });

    it("ignores other keys", () => {
      const { onChange } = renderYards({ value: "1" });

      fireEvent.keyDown(field(), { key: "a" });

      expect(onChange).not.toHaveBeenCalled();
    });

    it("submits with Enter", () => {
      const { onChange, onSubmit } = renderYards({ value: "12" });

      fireEvent.keyDown(field(), { key: "Enter" });

      expect(onSubmit).toHaveBeenCalledOnce();
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  it("stays in place but inactive when disabled", () => {
    const { onChange, onSubmit } = renderYards({ value: "", disabled: true });

    expect(field().disabled).toBe(true);
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    tap("10 yards");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
