import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Check } from "lucide-react";
import { createRef } from "react";
import type { FormEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";

const button = (name: string): HTMLElement => screen.getByRole("button", { name });

afterEach(cleanup);

describe("Button", () => {
  it("is named by its visible text and hides its icon from assistive technology", () => {
    render(<Button icon={Check}>Save</Button>);

    expect(button("Save").textContent).toBe("Save");
    expect(button("Save").querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("does not submit a form unless asked to", () => {
    const onSubmit = vi.fn<(event: FormEvent) => void>((event) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button>Cancel</Button>
        <Button type="submit">Save</Button>
      </form>,
    );

    fireEvent.click(button("Cancel"));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(button("Save"));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("announces a selection only when it can be selected", () => {
    render(
      <>
        <Button pressed>Rush</Button>
        <Button pressed={false}>Pass</Button>
        <Button>Save</Button>
      </>,
    );

    expect(button("Rush").getAttribute("aria-pressed")).toBe("true");
    expect(button("Pass").getAttribute("aria-pressed")).toBe("false");
    expect(button("Save").hasAttribute("aria-pressed")).toBe(false);
  });

  it("ignores presses while disabled", () => {
    const onClick = vi.fn<() => void>();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );

    fireEvent.click(button("Save"));

    expect(button("Save").matches(":disabled")).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("passes native attributes and its ref to the button element", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} aria-keyshortcuts="R" aria-expanded={false}>
        Rush
      </Button>,
    );

    expect(ref.current).toBe(button("Rush"));
    expect(button("Rush").getAttribute("aria-keyshortcuts")).toBe("R");
    expect(button("Rush").getAttribute("aria-expanded")).toBe("false");
  });

  it.each([
    { variant: "default", used: ["bg-surface", "border-control", "text-ink"] },
    { variant: "primary", used: ["bg-ink", "border-ink", "text-on-ink"] },
    { variant: "danger", used: ["bg-surface", "border-error", "text-error"] },
  ] as const)("uses the design tokens of the $variant variant", ({ variant, used }) => {
    render(<Button variant={variant}>Action</Button>);

    expect([...button("Action").classList]).toEqual(expect.arrayContaining([...used]));
  });

  it.each([
    { size: "default", height: "min-h-touch" },
    { size: "large", height: "min-h-touch-lg" },
  ] as const)("reserves the $size touch target", ({ size, height }) => {
    render(<Button size={size}>Action</Button>);

    expect([...button("Action").classList]).toEqual(
      expect.arrayContaining([height, "min-w-touch"]),
    );
  });
});
