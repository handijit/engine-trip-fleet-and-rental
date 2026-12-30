// Bugün's badges: whether a line is late, coming near or only waiting is said by its day alone.
// Every test that reads Bugün passes the same guard (`support/trip.ts`).
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { isDayTold } from "../support/today-line";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";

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
    // It loads the sample, as its siblings with this time do.
  }, 60_000);

  it("stands by its day and hour among those as pressing, whichever module it is of", () => {
    const w = openRental();
    const upkeep = (startOn: string, name: string): void => {
      w.call("upkeep.plan.set", {
        vehicle: w.clio.id,
        name,
        everyMonths: 1,
        everyKm: null,
        startOn,
      });
    };
    const other = w.vehicle(w.economy);
    const third = w.vehicle(w.economy);
    const man = w.driver("Ali Demir");
    // Three to be given on one day, written out of the order of their hours, and one the day before.
    for (const [vehicle, startsAt] of [
      [w.clio, "2026-12-24T15:00"],
      [other, "2026-12-24T09:00"],
      [third, "2026-12-23T18:00"],
    ] as const)
      w.save({
        customer: man.id,
        drivers: [{ customer: man.id }],
        vehicle: vehicle.id,
        startsAt,
        endsAt: "2026-12-28T12:00",
        total: tl(4_000),
        manualReason: "Anlaşma",
      });
    // Its day was between them; two of one day stay as they were given.
    upkeep("2026-11-24", "Yağ");
    upkeep("2026-11-20", "Filtre");
    w.go("2026-12-25T12:00");
    w.stock();
    const { items } = w.today();
    const late = items.filter(({ state }) => state === "late");
    expect(late.map(({ due }) => due)).toEqual([
      "2026-12-20",
      "2026-12-23T18:00",
      "2026-12-24",
      "2026-12-24T09:00",
      "2026-12-24T15:00",
    ]);
    // What is missing has no day: it stays over them, as it was.
    expect(items[0]).toMatchObject({ state: "missing" });
    const near = items.filter(({ state }) => state === "near");
    expect(near.map(({ due }) => due)).toEqual(
      near.map(({ due }) => due).toSorted()
    );
  });

  it("that opens a whole list is there however many lines wait", () => {
    const trip = openRental();
    const man = trip.driver("Veli Kaya");
    const { id } = trip.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
      total: tl(4_000),
      manualReason: "Anlaşma",
    });
    trip.sign(trip.out(id));
    // One passed while the vehicle was rented, one the day before.
    trip.call("charges.import", {
      file: "toll",
      headers: ["Plaka", "Geçiş Tarihi", "Giriş İstasyonu", "Geçiş Ücreti"],
      rows: ["23.12.2026 10:00", "21.12.2026 10:00"].map((at) => [
        trip.get("vehicles.vehicle", trip.clio.id)["plate"],
        at,
        "Kurtköy",
        "12,50",
      ]),
    });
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
