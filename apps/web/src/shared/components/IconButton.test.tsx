import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { X } from "lucide-react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { IconButton } from "./IconButton";
import type { IconButtonProps } from "./IconButton";

afterEach(cleanup);

describe("IconButton", () => {
  it("is named by its label, repeats it as a tooltip, and hides its icon", () => {
    render(<IconButton icon={X} label="Close" />);

    const button = screen.getByRole("button", { name: "Close" });
    expect(button.getAttribute("aria-label")).toBe("Close");
    expect(button.getAttribute("title")).toBe("Close");
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("is a square touch target that runs its action without submitting a form", () => {
    const onClick = vi.fn<() => void>();
    render(<IconButton icon={X} label="Close" onClick={onClick} />);

    const button = screen.getByRole("button", { name: "Close" });
    fireEvent.click(button);

    expect(onClick).toHaveBeenCalledOnce();
    expect(button.getAttribute("type")).toBe("button");
    expect([...button.classList]).toEqual(expect.arrayContaining(["min-h-touch", "min-w-touch"]));
  });

  it("requires a label, which is the only way to name it", () => {
    expectTypeOf<IconButtonProps["label"]>().toEqualTypeOf<string>();
    expectTypeOf<IconButtonProps>().not.toHaveProperty("aria-label");
    expectTypeOf<IconButtonProps>().not.toHaveProperty("children");
    expectTypeOf<{ readonly icon: typeof X }>().not.toExtend<IconButtonProps>();
  });
});
