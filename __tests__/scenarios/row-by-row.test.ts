// What a list or a statement asks for each of its rows is found by an index: one that goes through a
// table whole is not felt with ten records and stops the program with a hundred thousand.
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { rowReads } from "../support/plans";
import { openTrip } from "../support/trip";
import { everyList } from "../support/volume-limits";

/** What does not grow with the file. */
const SMALL = [
  // The vehicle classes, and rows no table holds.
  /^(?:SCAN|SEARCH) (?:trip_vehicle_class\b|\(subquery-\d+\)|\d+ CONSTANT ROWS?|CONSTANT ROW|\w+ VIRTUAL TABLE INDEX )/u,
  // What a customer looks for is held against the vehicles standing in the gallery, not those sold.
  /^SEARCH s USING INDEX trip_stock_vehicle_(?:i\d+|sale)_idx \(status=\?\)$/u,
  // The records above one, each found by its id.
  /^SCAN up$/u,
  // The open debts gathered once for the whole sum.
  /^SEARCH od USING AUTOMATIC COVERING INDEX \(account_id=\?\)/u,
];

it(
  "no row of a list, an account, Bugün or the bar goes through a table",
  { timeout: 120_000 },
  () => {
    const trip = openTrip({ sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const { db } = trip.engine().data;
    const accounts = trip.list("party.account", { limit: 500 }).rows;
    const work: readonly (readonly [string, () => void])[] = [
      ...everyList(trip).map(([name, , run]) => [name, run] as const),
      [
        "the accounts' statements",
        () => {
          for (const { id } of accounts)
            trip.call("party.account.statement", { customer: id });
        },
      ],
      ["Bugün", () => void trip.today()],
      ["the bottom bar", () => void trip.call("dashboard.bar")],
    ];
    const found = work.flatMap(([name, run]) =>
      rowReads(db, run)
        .filter((step) => !SMALL.some((small) => small.test(step)))
        .map((step) => `${step} — ${name}`)
    );
    // Each step once, with the first place that asks it.
    const steps = new Map(found.map((line) => [line.split(" — ")[0], line]));
    expect([...steps.values()]).toEqual([]);
  }
);
