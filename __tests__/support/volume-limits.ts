// What a large file is held to: each a name, the most milliseconds and what is asked.
import { performance } from "node:perf_hooks";

import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";

import type { Trip } from "./trip";

type Limit = readonly [name: string, limit: number, run: () => unknown];

const LIST_MS = 300;

const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

/** The names of those over their limit. */
const slowOf = (limits: readonly Limit[]): string[] =>
  limits
    .filter(([name, limit, run]) => {
      const times = [0, 1, 2].map(() => {
        const at = performance.now();
        run();
        return performance.now() - at;
      });
      // The first read also fills the page cache: it is printed, the middle one is held to the limit.
      const middle = [...times].sort((a, b) => a - b)[1] as number;
      say(
        `${name}: ${times.map((time) => time.toFixed(1)).join(" / ")} ms (${String(limit)})`
      );
      return middle > limit;
    })
    .map(([name]) => name);

/** Every list by each value of each of its filters and by each of its orders: none is left unmeasured. */
const everyList = (trip: Trip): Limit[] =>
  (ALL_RECORDS as readonly RecordDefinition[]).flatMap(
    ({ channel, fields, list }) => {
      if (channel === undefined) return [];
      const [first] = trip.list(channel, { limit: 1 }).rows;
      const valuesOf = (field: string, kind: string): unknown[] => {
        if (kind === "boolean") return [true, false];
        if (kind === "ref") return [[first?.[field]]];
        if (kind !== "choice")
          return [{ from: "2026-12-01", to: "2026-12-31" }];
        const { options = [] } = fields[field] as {
          options?: readonly { value: string }[];
        };
        return options.map(({ value }) => [value]);
      };
      const queries = [
        {},
        ...(list.filters ?? []).flatMap(({ id, field, kind }) =>
          valuesOf(field ?? id, kind).map((value) => ({
            filters: { [id]: value },
          }))
        ),
        ...list.columns
          .filter(({ sortable }) => sortable !== false)
          .flatMap(({ field }) =>
            ["asc", "desc"].map((direction) => ({ sort: { field, direction } }))
          ),
      ];
      return queries.map((query): Limit => [
        `list: ${channel} ${JSON.stringify(query)}`,
        LIST_MS,
        () =>
          trip.list(channel, {
            limit: 100,
            countLimit: LIST_COUNT_LIMIT,
            ...query,
          }),
      ]);
    }
  );

export type { Limit };
export { everyList, LIST_MS, say, slowOf };
