// A list a screen asks for by something its record does not know is refused, and a screen that
// shows only what arrived shows nothing: every filter written beside its list is one the list
// takes. Those that come from a variable are asked for real in react/refused-reads.
import { readdirSync, readFileSync } from "node:fs";

import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { expect, test } from "vitest";

const SCREENS = new URL("../lib/react/", import.meta.url);
const BODY = String.raw`\{((?:[^{}]|\{[^{}]*\})*)\}`;
const ASKED = [
  String.raw`"([\w.-]+):list",\s*\{\s*filters: ${BODY}`,
  String.raw`channel="([\w.-]+)"\s+filters=\{${BODY}\}`,
  String.raw`channel: "([\w.-]+)",\s*filters: ${BODY}`,
].map((source) => new RegExp(source, "gu"));

/** The lists the screens ask for, with the names they are narrowed by. */
const asked = (): Map<string, string> => {
  const found = new Map<string, string>();
  for (const file of readdirSync(SCREENS, { recursive: true }) as string[]) {
    if (!file.endsWith(".tsx")) continue;
    const text = readFileSync(new URL(file, SCREENS), "utf8");
    for (const [, channel, body] of ASKED.flatMap((source) => [
      ...text.matchAll(source),
    ]))
      for (const [, name] of (body as string)
        .replaceAll(/\{[^{}]*\}|\[[^\]]*\]|\([^()]*\)/gu, "")
        .matchAll(/(?:^|,)\s*"?([\w-]+)\b/gu))
        found.set(`${channel as string} ${name as string}`, file);
  }
  return found;
};

test("the lists take every filter the screens send", () => {
  const known = new Map(
    ALL_RECORDS.map(({ channel, list }) => [
      channel,
      (list.filters ?? []).map(({ id }) => id),
    ])
  );
  const filters = asked();
  expect(filters.size).toBeGreaterThan(8);
  const unknown = [...filters].filter(([key]) => {
    const [channel, name] = key.split(" ") as [string, string];
    return known.get(channel)?.includes(name) !== true;
  });
  expect(unknown).toEqual([]);
});
