import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { List, ListItem } from "./List";

afterEach(cleanup);

describe("List", () => {
  it("is a named list of its items", () => {
    render(
      <List label="Recent plays">
        <ListItem>Rush #22, +3</ListItem>
        <ListItem>Incomplete #7</ListItem>
      </List>,
    );

    const list = screen.getByRole("list", { name: "Recent plays" });
    expect(list.tagName).toBe("UL");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toStrictEqual(["Rush #22, +3", "Incomplete #7"]);
  });

  it("keeps its list role explicit, because Safari drops it from lists without markers", () => {
    render(
      <List label="Recent plays">
        <ListItem>Rush #22, +3</ListItem>
      </List>,
    );

    expect(screen.getByRole("list", { name: "Recent plays" }).getAttribute("role")).toBe("list");
  });

  it("can number its items when their order matters", () => {
    render(
      <List label="Drive" ordered>
        <ListItem>Rush #22, +3</ListItem>
      </List>,
    );

    expect(screen.getByRole("list", { name: "Drive" }).tagName).toBe("OL");
  });
});
