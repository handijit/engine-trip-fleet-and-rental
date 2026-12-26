// A button that drops its work's promise (`onClick={() => void …}`) stands still until the answer
// and takes a second press. It returns the promise, or says itself that it is at work.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
const DROPPED = [
  // A button's own handler, or the one given to a page's step, menu, list, row or statement.
  /\bon(?:Click|Select|Print|Export|Confirm|RowActivate)(?:=\{|: )(?:\([^)]*\)|\w+) =>\s*void (?=\w)/g,
  // One written apart and given to a button by its name.
  /\([^()]*\): void =>\s*void (?=\w)/g,
];
/** A message's own action goes with its press. */
const isOfMessage = (before: string): boolean =>
  /action: \{\s*label: [^{}]*$/.test(before);

it("has no button that drops the promise of its work", () => {
  const found = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) => {
      const text = readFileSync(join(ROOT, file), "utf8");
      return DROPPED.flatMap((dropped) => [...text.matchAll(dropped)])
        .filter(({ index }) => !isOfMessage(text.slice(0, index)))
        .map(({ index }) => `${file}: ${text.slice(index, index + 60)}`);
    });
  expect(found).toEqual([]);
});
