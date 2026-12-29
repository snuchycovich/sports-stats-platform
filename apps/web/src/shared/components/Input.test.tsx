import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Input } from "./Input";

const field = (name: string): HTMLElement => screen.getByRole("textbox", { name });

/** The text of the elements that `aria-describedby` points to. */
const descriptionOf = (element: HTMLElement): string =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();

afterEach(cleanup);

describe("Input", () => {
  it("is named by a visible label linked to it", () => {
    render(<Input label="Jersey number" />);

    const label = screen.getByText("Jersey number", { exact: true });
    expect(label.tagName).toBe("LABEL");
    expect(label.getAttribute("for")).toBe(field("Jersey number").id);
  });

  it("keeps the labels of several inputs apart", () => {
    render(
      <>
        <Input label="First name" />
        <Input label="Last name" />
      </>,
    );

    expect(field("First name").id).not.toBe(field("Last name").id);
  });

  it("is valid and has no description by default", () => {
    render(<Input label="Jersey number" />);

    expect(field("Jersey number").getAttribute("aria-invalid")).not.toBe("true");
    expect(field("Jersey number").hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("links its error message and announces it with an icon", () => {
    render(<Input label="Jersey number" error="Enter zero or greater." />);

    expect(field("Jersey number").getAttribute("aria-invalid")).toBe("true");
    expect(descriptionOf(field("Jersey number"))).toBe("Enter zero or greater.");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Enter zero or greater.");
    expect(alert.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("describes itself with its hint, then its error", () => {
    render(
      <Input label="Jersey number" hint="As seen on the field." error="Enter zero or greater." />,
    );

    expect(descriptionOf(field("Jersey number"))).toBe(
      "As seen on the field. Enter zero or greater.",
    );
  });

  it("passes native attributes, events, and its ref to the input element", () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn<(value: string) => void>();
    render(
      <Input
        ref={ref}
        label="Jersey number"
        inputMode="numeric"
        onChange={(event) => onChange(event.target.value)}
      />,
    );

    fireEvent.change(field("Jersey number"), { target: { value: "81" } });

    expect(ref.current).toBe(field("Jersey number"));
    expect(ref.current?.getAttribute("inputmode")).toBe("numeric");
    expect(onChange).toHaveBeenCalledWith("81");
  });

  it("reserves the touch target and a text size that phones do not zoom", () => {
    render(<Input label="Jersey number" />);

    expect([...field("Jersey number").classList]).toEqual(
      expect.arrayContaining(["min-h-touch", "text-base", "border-control"]),
    );
  });
});
