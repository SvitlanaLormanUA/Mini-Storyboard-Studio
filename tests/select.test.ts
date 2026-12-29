import { describe, expect, it } from "vitest";
import { select } from "../web/src/ui/select.ts";

const items = ["Maya waits", "Claire arrives", "Maya reads", "Waiter", "Railing"];
const text = (item: string) => item;

describe("select", () => {
  it("searches regardless of case and combines search with a filter", () => {
    expect(select(items, { text, search: " MAYA " }).data).toEqual(["Maya waits", "Maya reads"]);
    const filter = (item: string) => item.endsWith("reads");
    expect(select(items, { text, search: "maya", filter }).data).toEqual(["Maya reads"]);
  });

  it("splits into pages and counts all matches", () => {
    const page = select(items, { text, pageSize: 2, pageIndex: 1 });
    expect(page).toEqual({
      data: ["Maya reads", "Waiter"],
      total: 5,
      pageIndex: 1,
      pageCount: 3,
      pageSize: 2,
    });
  });

  it("falls back to the last page when the list has shrunk", () => {
    expect(select(items, { text, pageSize: 2, pageIndex: 9 }).data).toEqual(["Railing"]);
    expect(select([], { text, pageSize: 2, pageIndex: 9 })).toMatchObject({
      pageIndex: 0,
      total: 0,
    });
  });
});
