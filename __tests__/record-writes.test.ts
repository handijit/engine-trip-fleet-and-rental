// A record's client answers a refusal instead of throwing it, and what `rowOf` throws then is known
// to a new record's page alone. A dialog that wrote with it said "eklendi" over a row that was never
// written: it writes with `call`, whose refusal it shows under the field.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, it } from "vitest";

const ROOT = resolve(__dirname, "../lib/react");
const WRITE =
  /createRecordClient\((?:[^()]|\([^()]*\))*\)\s*\.(?:remove|restore|save)\(/gu;

it("writes with a record's client only where its refusal is unwrapped and shown", () => {
  const writes = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".tsx"))
    .flatMap((name) => {
      const source = readFileSync(resolve(ROOT, name), "utf8");
      return [...source.matchAll(WRITE)].map(({ index }) => ({
        name,
        isShown:
          /rowOf\(\s*await$/u.test(source.slice(0, index).trimEnd()) &&
          source.includes("instanceof RecordRefusal"),
      }));
    });
  expect(writes.length).toBeGreaterThan(0);
  expect(writes.filter(({ isShown }) => !isShown)).toEqual([]);
});
