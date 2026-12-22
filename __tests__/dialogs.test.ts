// Every form of the engine is app-kit's WriteFormDialog: what is typed in it is not lost.
import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("has no dialog that drops what is typed without a question", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  // Nothing is entered in these: a charge's and a search's facts, and the days a caller asks about.
  const reads = ["charges/page.tsx", "gallery/wanted.tsx", "rental/ask.tsx"];
  expect(auditDialogs({ pages: PAGES, reads })).toEqual([]);
});

// `useUnsavedWork` alone asks only at the window's close: the menu and Back would drop the draft.
it("asks before a screen of its own drops a draft", () => {
  expect(
    Object.entries(PAGES).flatMap(([path, source]) =>
      source.includes("useUnsavedWork") ? [path] : []
    )
  ).toEqual([]);
});
