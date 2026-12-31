// No movement of an account shows the word its package keeps it under ("accrual", "installment").
import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openPublished } from "../support/published";
import { openTrip } from "../support/trip";
import type { Trip } from "../support/trip";

const RAW =
  /\b(?:accrual|installment|charge|collection|payment|invoice|opening|adjustment|return)\b/iu;
type Line = Readonly<
  Record<"type" | "no" | "label" | "description", string | undefined>
>;

/** What every customer's account says, on the screen and on the paper. */
const saidOf = (trip: Trip): { long: number; raw: string[] } => {
  const raw: string[] = [];
  let long = 0;
  for (const { id } of trip.list("party.account", { limit: 200 }).rows) {
    const { rows } = trip.call<{ rows: Line[] }>("party.account.statement", {
      customer: id,
    });
    for (const { type, no, label, description } of rows) {
      if (type === "Aylık kira") long += 1;
      raw.push(
        ...[type, no, label, description].filter(
          (text): text is string => text !== undefined && RAW.test(text)
        )
      );
    }
    const paper = trip.text(trip.print("account-statement", id).html);
    if (RAW.test(paper)) raw.push(paper);
  }
  return { long, raw };
};

it("a program's accounts are all in Turkish, a long rental's months too", () => {
  const trip = openTrip({ program: PROGRAM, sector: { sample: SAMPLE } });
  trip.call("sample.load");
  const { long, raw } = saidOf(trip);
  expect(raw).toEqual([]);
  expect(long).toBeGreaterThan(0);
});

it("those of a published version's file too", () => {
  const trip = openTrip();
  openPublished(trip);
  const { long, raw } = saidOf(trip);
  expect(raw).toEqual([]);
  expect(long).toBeGreaterThan(0);
});
