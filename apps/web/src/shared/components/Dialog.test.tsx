import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

/** A page that opens the dialog from a button, as the capture screen does. */
const Page = ({ onClose }: { readonly onClose?: () => void }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Statistics
      </button>
      <Dialog
        title="Game statistics"
        open={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
      >
        <button type="button">Filter</button>
      </Dialog>
    </>
  );
};

const opener = (): HTMLElement => screen.getByText("Statistics", { exact: true });
const dialog = (): HTMLElement => screen.getByRole("dialog", { name: "Game statistics" });

const openDialog = async (): Promise<void> => {
  opener().focus();
  fireEvent.click(opener());
  await waitFor(() => expect(dialog().contains(document.activeElement)).toBe(true));
};

const closeButton = (): HTMLElement => within(dialog()).getByRole("button", { name: "Close" });

/** A tap on the page around the dialog, as the browser reports it. */
const tapOutside = (): void => {
  fireEvent.pointerDown(document.body);
  fireEvent.mouseDown(document.body);
  fireEvent.pointerUp(document.body);
  fireEvent.mouseUp(document.body);
  fireEvent.click(document.body);
};

const expectClosed = async (): Promise<void> => {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

afterEach(cleanup);

describe("Dialog", () => {
  it("is absent until it is opened", () => {
    render(<Page />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a dialog named by its visible title, and takes the focus when it opens", async () => {
    render(<Page />);

    await openDialog();

    expect(within(dialog()).getByRole("heading", { name: "Game statistics" })).toBeTruthy();
    expect(within(dialog()).getByRole("button", { name: "Filter" })).toBeTruthy();
  });

  it("hides the page behind it from assistive technology", async () => {
    render(<Page />);

    await openDialog();

    expect(screen.queryByRole("button", { name: "Statistics" })).toBeNull();
  });

  it.each([
    { way: "its close button", close: () => fireEvent.click(closeButton()) },
    { way: "Escape", close: () => fireEvent.keyDown(dialog(), { key: "Escape" }) },
    { way: "a tap outside", close: tapOutside },
  ])("closes with $way and returns the focus to the control that opened it", async ({ close }) => {
    const onClose = vi.fn<() => void>();
    render(<Page onClose={onClose} />);
    await openDialog();

    close();

    await expectClosed();
    expect(onClose).toHaveBeenCalledOnce();
    await waitFor(() => expect(document.activeElement).toBe(opener()));
  });

  it("stays open after a tap on its own content", async () => {
    const onClose = vi.fn<() => void>();
    render(<Page onClose={onClose} />);
    await openDialog();

    fireEvent.pointerDown(screen.getByRole("heading", { name: "Game statistics" }));
    fireEvent.click(screen.getByRole("heading", { name: "Game statistics" }));

    expect(onClose).not.toHaveBeenCalled();
    expect(dialog()).toBeTruthy();
  });

  it("stays open when its owner does not accept the close, as with unsaved changes", async () => {
    const onClose = vi.fn<() => void>();
    render(
      <Dialog title="Game statistics" open onClose={onClose}>
        <p>Unsaved changes</p>
      </Dialog>,
    );

    fireEvent.click(closeButton());
    fireEvent.keyDown(dialog(), { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(2);
    expect(dialog().textContent).toContain("Unsaved changes");
  });
});
