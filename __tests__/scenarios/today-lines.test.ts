// Bugün's badges: whether a line is late, coming near or only waiting is said by its day alone.
// Every test that reads Bugün passes the same guard (`support/trip.ts`).
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { isDayTold } from "../support/today-line";
import { openTrip } from "../support/trip";

const line = {
  group: "papers",
  id: "1",
  title: "KS-000001",
  text: "Teslim belgesi kiracıya verilmedi",
  due: null,
  state: "waiting",
};

describe("a line of Bugün", () => {
  it("without a day is never coming near nor late", () => {
    expect(isDayTold(line)).toBe(true);
    expect(isDayTold({ ...line, state: "missing" })).toBe(true);
    expect(isDayTold({ ...line, state: "near" })).toBe(false);
    expect(isDayTold({ ...line, state: "late" })).toBe(false);
    // Its text names a day it did not give.
    expect(isDayTold({ ...line, text: "Son günü 24.12.2026" })).toBe(false);
  });

  it("with a day, or a km that is full, never only waits", () => {
    const due = "2026-12-24";
    expect(isDayTold({ ...line, due, state: "near" })).toBe(true);
    expect(isDayTold({ ...line, due })).toBe(false);
    expect(isDayTold({ ...line, isOver: true })).toBe(false);
  });

  it("says so in both samples, the late ones first and the undated ones last", () => {
    const trip = openTrip({ sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const { items } = trip.today();
    const groupsOf = (isDated: boolean) => [
      ...new Set(
        items
          .filter(({ due }) => (due !== null) === isDated)
          .map(({ group }) => group)
      ),
    ];
    expect(groupsOf(true).length).toBeGreaterThan(3);
    expect(groupsOf(false)).toEqual(
      expect.arrayContaining(["charges", "stock-file", "deals"])
    );
    const order = items.map(({ state }) =>
      state === "missing" ? 0 : ["late", "near", "waiting"].indexOf(state)
    );
    expect(order).toEqual([...order].sort());
    const file = items.filter(({ group }) => group === "stock-file");
    expect(new Set(file.map(({ state }) => state))).toEqual(
      new Set(["missing"])
    );
  });

  it("that opens a whole list is there however many lines wait", () => {
    const trip = openTrip({ sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const before = trip.today();
    expect(before.total).toBe(before.items.length);
    for (let count = 0; count < 200; count += 1) trip.stock();
    const { items, total } = trip.today();
    expect(total).toBe(before.total + 200);
    expect(items).toHaveLength(200);
    expect(items.slice(-2).map(({ id }) => id)).toEqual([
      "charges:unmatched",
      "charges:matched",
    ]);
  });
});
