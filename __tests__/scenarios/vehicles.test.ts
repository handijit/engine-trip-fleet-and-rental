import { describe, expect, it } from "vitest";

import { attach, DAY, openTrip, rent, tl } from "../support/trip";
import type { Row, Trip } from "../support/trip";

const VEHICLE = "vehicles.vehicle";
const EXPENSE = "vehicles.expense";

const open = () => {
  const trip = openTrip();
  const economy = trip.vehicleClass("Ekonomi");
  return { trip, economy };
};
const states = (trip: Trip, filters: object): unknown[] =>
  trip.list(VEHICLE, { filters }).rows.map((row) => row["plate"]);
/** What each use of a vehicle does to its card, a booking and an expense taken back since. */
const USES: readonly (readonly [
  string,
  (trip: Trip, vehicle: string, vehicleClass: string) => void,
])[] = [
  [
    "a cancelled booking",
    (trip, vehicle, vehicleClass) => {
      const booking = trip.add("rental.reservation", {
        contact_name: "Veli Can",
        phone: "0532 777 11 22",
        vehicle_class: vehicleClass,
        vehicle,
        pickup_at: "2027-01-10T10:00",
        return_at: "2027-01-12T10:00",
        channel: "phone",
      });
      trip.call("rental.reservation.cancel", {
        reservation: booking.id,
        reason: "Vazgeçti",
      });
    },
  ],
  [
    "a toll the company paid",
    (trip, vehicle) => {
      const toll = trip.add("charges.chargeback", {
        charge_kind: "toll",
        vehicle,
        occurred_at: `${DAY}T00:30`,
        amount: tl(50),
      });
      trip.call("charges.waive", { charges: [toll.id], reason: "Bizden" });
    },
  ],
  [
    "an expense taken back",
    (trip, vehicle) => {
      const expense = trip.add(EXPENSE, {
        vehicle,
        expense_kind: "repair",
        spent_on: DAY,
        amount: tl(100),
      });
      trip.call("vehicles.expense.reverse", { expense: expense.id });
    },
  ],
  [
    "days in the workshop",
    (trip, vehicle) => {
      trip.call("upkeep.send", {
        vehicle,
        note: "Fren",
        until: "2027-01-12T10:00",
      });
    },
  ],
  [
    "a maintenance plan",
    (trip, vehicle) => {
      trip.call("upkeep.plan.set", {
        vehicle,
        name: "Periyodik bakım",
        everyMonths: 12,
        everyKm: null,
      });
    },
  ],
  [
    "a damage marked",
    (trip, vehicle) => {
      trip.call("vehicles.damage.mark", {
        vehicle,
        marks: [{ partCode: "hood", kind: "dented", size: "small" }],
      });
    },
  ],
  [
    "a paper",
    (trip, vehicle) => {
      attach(trip, "trip.vehicle", vehicle, "Ruhsat");
    },
  ],
];

describe("a vehicle", () => {
  it("is removed when nothing was ever written on it", () => {
    const { trip, economy } = open();
    expect(trip.remove(VEHICLE, trip.vehicle(economy))).toBeUndefined();
  });

  it.each(USES)("is not removed from under %s", (_, write) => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy);
    write(trip, clio.id, economy.id);
    expect(trip.remove(VEHICLE, clio)).toBe("CONFLICT");
  });

  it("keeps the registry's, the profile's and the engine's own fields on one card", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy, {
      plate: "34 abc 123",
      model_year: 2023,
      vin: "VF1RJA00066123456",
      color: "Beyaz",
      body: "hatchback",
      fuel: "petrol",
      transmission: "manual",
      km: 42_000,
      inspection_on: "2027-03-01",
      hgs_tag_no: "TAG1",
    });
    expect(clio).toMatchObject({
      plate: "34 ABC 123",
      title: "Renault Clio 2023",
      state: "available",
      status: "available",
      km: 42_000,
      next_document_on: "2027-03-01",
      is_document_due: false,
      hgs_tag_no: "TAG1",
      vehicle_class: economy.id,
    });
    const moved = trip.change(VEHICLE, clio, {
      status: "out_of_service",
      hgs_tag_no: null,
      km: 42_500,
    });
    expect(moved).toMatchObject({
      state: "out_of_service",
      km: 42_500,
      hgs_tag_no: null,
    });
    expect(trip.change(VEHICLE, clio, { color: null })["color"]).toBeNull();
    for (const search of ["34 ABC 123", "34abc123", "abc 12", "123456", "clio"])
      expect(trip.list(VEHICLE, { search }).total, search).toBe(1);
    expect(trip.list(VEHICLE, { search: "34 ABD" }).total).toBe(0);
    expect(
      trip.refusal(`${VEHICLE}:save`, {
        plate: "34 ABC 123",
        make: "Fiat",
        model: "Egea",
        vehicle_class: economy.id,
      })
    ).toBe("CONFLICT");
    expect(
      trip.refusal(`${VEHICLE}:save`, {
        plate: "34 DEF 1",
        make: "Fiat",
        model: "Egea",
      })
    ).toBe("INVALID");
  });

  it("refuses a km below the last one on the card, and keeps it as suspicious by hand", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy, { km: 42_000 });
    const save = (km: number) =>
      trip.refusal(`${VEHICLE}:save`, {
        id: clio.id,
        version: trip.get(VEHICLE, clio.id).version,
        km,
      });
    expect(save(41_000)).toBe("INVALID");
    trip.days(1);
    expect(save(4_200_000)).toBe("INVALID");
    const { reading, suspicious } = trip.call<{
      reading: string;
      suspicious: boolean;
    }>("vehicles.meter.record", { vehicle: clio.id, km: 41_000 });
    expect(suspicious).toBe(true);
    expect(trip.get(VEHICLE, clio.id)["km"]).toBe(42_000);
    trip.call("vehicles.meter.confirm", { reading });
    expect(trip.get(VEHICLE, clio.id)["km"]).toBe(41_000);
    trip.call("vehicles.meter.void", { reading, reason: "Yanlış yazıldı" });
    expect(trip.get(VEHICLE, clio.id)["km"]).toBe(42_000);
    const history = trip.call<{ rows: Row[] }>("vehicles.meter.history", {
      vehicle: clio.id,
    }).rows;
    expect(history).toHaveLength(2);
    expect(history.find((row) => row.id === reading)).toMatchObject({
      isVoided: true,
      km: 41_000,
    });
    expect(
      trip.refusal("vehicles.meter.record", { vehicle: "yok", km: 1 })
    ).toBe("NOT_FOUND");
  });

  it("reads its state from its rentals, and is found by it", () => {
    const { trip, economy } = open();
    const [out, soon, later, shop] = [1, 2, 3, 4].map((n) =>
      trip.vehicle(economy, { plate: `34 AB ${String(n)}00` })
    ) as [Row, Row, Row, Row];
    rent(trip, out, ["2026-12-20T10:00", "2026-12-24T10:00"], "out");
    rent(trip, soon, ["2026-12-22T18:00", "2026-12-24T10:00"]);
    rent(trip, later, ["2026-12-28T18:00", "2026-12-29T10:00"]);
    trip.call("upkeep.send", { vehicle: shop.id, note: "Balata" });
    expect(states(trip, { state: ["rented"] })).toEqual(["34 AB 100"]);
    expect(states(trip, { state: ["reserved"] })).toEqual(["34 AB 200"]);
    expect(states(trip, { state: ["available", "maintenance"] })).toEqual([
      "34 AB 300",
      "34 AB 400",
    ]);
    expect(states(trip, { "vehicle-class": [economy.id] })).toHaveLength(4);
    expect(trip.today().figures).toMatchObject({
      available: 1,
      rented: 1,
      off: 1,
    });
    expect(trip.remove(VEHICLE, out)).toBe("CONFLICT");
    expect(trip.remove(VEHICLE, shop)).toBe("CONFLICT");
    expect(trip.list(VEHICLE).total).toBe(4);
  });

  it("says which papers end soon, on Bugün too", () => {
    const { trip, economy } = open();
    trip.vehicle(economy, {
      plate: "34 AB 100",
      inspection_on: "2026-12-20",
      insurance_on: "2026-12-22",
      casco_on: "2027-06-01",
    });
    trip.vehicle(economy, { plate: "34 AB 200", casco_on: "2027-01-10" });
    trip.vehicle(economy, {
      plate: "34 AB 300",
      casco_on: "2027-01-10",
      status: "sold",
    });
    expect(states(trip, { "document-due": true })).toEqual([
      "34 AB 100",
      "34 AB 200",
      "34 AB 300",
    ]);
    expect(states(trip, { "document-due": false })).toEqual([]);
    const { items } = trip.today();
    expect(items.map(({ title, text, state }) => [title, text, state])).toEqual(
      [
        ["34 AB 100 · Muayene", "2 gün geçti", "late"],
        ["34 AB 100 · Trafik sigortası", "Bugün bitiyor", "near"],
        ["34 AB 200 · Kasko", "19 gün kaldı", "near"],
      ]
    );
    expect(trip.call<Row[]>("vehicles.docs.due", { days: 5 })).toHaveLength(2);
    expect(trip.call<Row[]>("vehicles.docs.due")).toHaveLength(3);
  });

  it("draws its damage: marked, repaired, opened again", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy, { body: "hatchback" });
    const read = (withClosed = false) =>
      trip.call<{ body: string; marks: Row[] }>("vehicles.damage.read", {
        vehicle: clio.id,
        withClosed,
      });
    trip.call("vehicles.damage.mark", {
      vehicle: clio.id,
      marks: [
        { partCode: "hood", kind: "scratched", size: "small", note: "Çizik" },
        { partCode: "left_front_door", kind: "painted" },
      ],
    });
    const { body, marks } = read();
    expect(body).toBe("hatchback");
    expect(marks).toHaveLength(2);
    const [mark] = marks as [Row];
    trip.call("vehicles.damage.repair", {
      mark: mark.id,
      version: mark.version,
    });
    expect(read().marks).toHaveLength(1);
    const closed = read(true).marks.find((one) => one.id === mark.id) as Row;
    trip.call("vehicles.damage.reopen", {
      mark: mark.id,
      version: closed.version,
    });
    expect(read().marks).toHaveLength(2);
    expect(
      trip.refusal("vehicles.damage.mark", {
        vehicle: clio.id,
        marks: [{ partCode: "", kind: "scratched" }],
      })
    ).toBe("INVALID");
  });
});

it("a vehicle's readings are all there, a page at a time", () => {
  const { trip, economy } = open();
  const clio = trip.vehicle(economy, { km: 1_000 });
  for (let at = 1; at <= 1_004; at += 1) {
    trip.clock.now += 60_000;
    trip.call("vehicles.meter.record", { vehicle: clio.id, km: 1_000 + at });
  }
  const page = (offset: number) =>
    trip.call<{ rows: { km: number }[]; total: number }>(
      "vehicles.meter.history",
      { vehicle: clio.id, offset, limit: 100 }
    );
  const { rows, total } = page(0);
  expect([rows.length, rows[0]?.km, total]).toEqual([100, 2_004, 1_005]);
  expect(page(1_000).rows.at(-1)).toMatchObject({ km: 1_000 });
});

describe("an expense", () => {
  it("is what is owed to its supplier, and is taken back by a row of its own", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy);
    const garage = trip.customer("Usta Servis", { kind: "supplier" });
    const save = (more: object = {}): Row =>
      trip.add(EXPENSE, {
        vehicle: clio.id,
        expense_kind: "repair",
        spent_on: DAY,
        amount: tl(1_000),
        vat_amount: tl(200),
        ...more,
      });
    const debt = save({ supplier: garage.id, note: "Fren" });
    expect(debt).toMatchObject({ total: tl(1_200), note: "Fren" });
    expect(debt["title"]).toMatch(/^Onarım · 34 KRL/);
    expect(trip.balance(garage)).toBe(-tl(1_200));
    save();
    expect(trip.list(EXPENSE, { filters: { kind: ["repair"] } }).total).toBe(2);
    expect(
      trip.list(EXPENSE, {
        filters: {
          vehicle: [clio.id],
          period: { from: "2026-12-01", to: "2026-12-31" },
        },
        sort: { field: "total", direction: "desc" },
      }).total
    ).toBe(2);
    expect(
      trip.list(EXPENSE, { filters: { period: { from: "2027-01-01" } } }).total
    ).toBe(0);
    expect(
      trip.list(EXPENSE, { filters: { period: { to: "2026-01-01" } } }).total
    ).toBe(0);
    expect(
      trip.refusal(`${EXPENSE}:save`, {
        id: debt.id,
        version: debt.version,
        amount: 1,
      })
    ).toBe("WRONG_STATUS");
    expect(
      trip.refusal(`${EXPENSE}:remove`, { id: debt.id, version: debt.version })
    ).toBe("WRONG_STATUS");
    trip.call("vehicles.expense.reverse", { expense: debt.id });
    expect(trip.balance(garage)).toBe(0);
    expect(trip.list(EXPENSE).total).toBe(1);
    expect(trip.refusal("vehicles.expense.reverse", { expense: debt.id })).toBe(
      "WRONG_STATUS"
    );
    expect(trip.remove(VEHICLE, clio)).toBe("CONFLICT");
  });

  it("comes in from a spreadsheet, and goes back out", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy, { plate: "34 ABC 123" });
    const request = {
      fileName: "masraflar.xlsx",
      rows: [
        ["34 ABC 123", "Lastik", "22.12.2026", "4000"],
        ["34 ABC 123", "Yakıt", "21.12.2026", "1500,50"],
      ],
      mapping: { vehicle: 0, expense_kind: 1, spent_on: 2, amount: 3 },
    };
    expect(trip.answer(`${EXPENSE}:import-preview`, request)).toMatchObject({
      createCount: 2,
      errorCount: 0,
    });
    const { batchId } = trip.answer<{ batchId: number }>(
      `${EXPENSE}:import-commit`,
      request
    );
    expect(
      trip.list(EXPENSE).rows.map((row) => [row["vehicle"], row["amount"]])
    ).toEqual([
      [clio.id, tl(4_000)],
      [clio.id, 150_050],
    ]);
    trip.answer(`${EXPENSE}:import-undo`, batchId);
    expect(trip.list(EXPENSE).total).toBe(0);
  });
});

describe("maintenance", () => {
  it("falls due by its months or its km, for a vehicle or a whole class", () => {
    const { trip, economy } = open();
    const [clio, megane] = [
      trip.vehicle(economy, { plate: "34 AB 100", km: 10_000 }),
      trip.vehicle(economy, { plate: "34 AB 200", km: 50_000 }),
    ];
    const plan = {
      name: "Periyodik bakım",
      everyMonths: 12,
      everyKm: 15_000,
    };
    expect(
      trip.call("upkeep.plan.set", { ...plan, vehicleClass: economy.id })
    ).toEqual({ vehicles: 2 });
    const plansOf = (vehicle: Row) =>
      trip.call<Row[]>("upkeep.plan.list", { vehicle: vehicle.id });
    const [first] = plansOf(clio) as [Row];
    expect(first).toMatchObject({
      everyMonths: 12,
      everyKm: 15_000,
      nextOn: "2027-12-22",
      nextKm: 25_000,
      startOn: DAY,
    });
    // The class's plan again changes the vehicle's own, and does not start it anew.
    trip.days(10);
    trip.call("upkeep.plan.set", {
      ...plan,
      everyMonths: 6,
      vehicleClass: economy.id,
    });
    expect(plansOf(clio)).toHaveLength(1);
    expect(plansOf(clio)[0]).toMatchObject({ nextOn: "2027-06-22" });
    trip.call("upkeep.plan.set", {
      vehicle: megane.id,
      name: "Triger",
      everyMonths: null,
      everyKm: 60_000,
      startOn: "2026-01-01",
      startKm: 0,
    });
    expect(trip.call("upkeep.due")).toEqual([]);
    trip.days(200);
    trip.call("vehicles.meter.record", { vehicle: megane.id, km: 61_000 });
    const due = trip.call<Row[]>("upkeep.due", { days: 0 });
    expect(due.map((row) => [row["plate"], row["name"]]).sort()).toEqual([
      ["34 AB 100", "Periyodik bakım"],
      ["34 AB 200", "Periyodik bakım"],
      ["34 AB 200", "Triger"],
    ]);
    expect(trip.today().items.map(({ text }) => text)).toEqual(
      expect.arrayContaining(["Günü geçti", "60.000 km doldu"])
    );
    const triger = plansOf(megane).find(
      (row) => row["name"] === "Triger"
    ) as Row;
    trip.call("upkeep.plan.remove", {
      plan: triger.id,
      version: triger.version,
    });
    expect(plansOf(megane)).toHaveLength(1);
    const [kept] = plansOf(megane) as [Row];
    trip.call("upkeep.plan.set", {
      ...plan,
      plan: { id: kept.id, version: kept.version },
      name: "Büyük bakım",
      vehicle: megane.id,
    });
    expect(plansOf(megane)[0]).toMatchObject({ name: "Büyük bakım" });
    for (const bad of [
      { ...plan, vehicle: megane.id, everyMonths: null, everyKm: null },
      { ...plan },
    ])
      expect(trip.refusal("upkeep.plan.set", bad)).toBe("INVALID");
  });

  it("is not asked for a vehicle that is gone, and starts without a km where none is known", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy);
    trip.call("upkeep.plan.set", {
      vehicle: clio.id,
      name: "Yağ",
      everyMonths: 1,
      everyKm: null,
    });
    expect(
      trip.call<Row[]>("upkeep.plan.list", { vehicle: clio.id })[0]
    ).toMatchObject({ startKm: null });
    trip.days(60);
    expect(trip.call("upkeep.due")).toHaveLength(1);
    trip.change(VEHICLE, clio, { status: "sold" });
    expect(trip.call("upkeep.due")).toEqual([]);
  });

  it("is done once with its expense, and undone with it", () => {
    const { trip, economy } = open();
    const clio = trip.vehicle(economy, { km: 24_000 });
    trip.call("upkeep.plan.set", {
      vehicle: clio.id,
      name: "Yağ",
      everyMonths: 1,
      everyKm: null,
    });
    const planOf = () =>
      (trip.call<Row[]>("upkeep.plan.list", { vehicle: clio.id }) as [Row])[0];
    trip.days(35);
    expect(trip.today().items[0]).toMatchObject({ text: "Günü geçti" });
    trip.call("upkeep.send", { vehicle: clio.id, note: "Yağ değişimi" });
    const { expense } = trip.call<{ expense: string }>("upkeep.record", {
      vehicle: clio.id,
      plan: planOf().id,
      doneOn: "2027-01-26",
      km: 25_000,
      amount: tl(2_000),
    });
    expect(planOf()).toMatchObject({
      lastOn: "2027-01-26",
      nextOn: "2027-02-26",
    });
    expect(trip.today().items[0]).toMatchObject({ text: "Günü yaklaşıyor" });
    expect(trip.get(VEHICLE, clio.id)).toMatchObject({
      status: "available",
      km: 25_000,
    });
    // Another expense of the vehicle is not the maintenance's.
    trip.call("vehicles.expense.reverse", {
      expense: trip.add(EXPENSE, {
        vehicle: clio.id,
        expense_kind: "other",
        spent_on: DAY,
        amount: tl(10),
      }).id,
    });
    expect(planOf()).toMatchObject({ lastOn: "2027-01-26" });
    trip.call("vehicles.expense.reverse", { expense });
    expect(planOf()).toMatchObject({ lastOn: null, nextOn: "2027-01-22" });
    // Without a cost or a plan it is only a km and a day.
    expect(
      trip.call("upkeep.record", { vehicle: clio.id, doneOn: "2027-01-20" })
    ).toEqual({ expense: null });
    expect(
      trip.call("upkeep.record", {
        vehicle: clio.id,
        plan: planOf().id,
        doneOn: "2027-01-20",
        km: 24_500,
      })
    ).toEqual({ expense: null });
    for (const bad of [
      { doneOn: "2030-01-01" },
      { doneOn: "2027-01-26", km: 1_000 },
    ])
      expect(trip.refusal("upkeep.record", { vehicle: clio.id, ...bad })).toBe(
        "INVALID"
      );
  });

  it("is not begun under a renter, and ends when the vehicle is back", () => {
    const { trip, economy } = open();
    const [out, booked, sold] = [
      trip.vehicle(economy),
      trip.vehicle(economy),
      trip.vehicle(economy, { status: "sold" }),
    ];
    rent(trip, out, ["2026-12-20T10:00", "2026-12-24T10:00"], "out");
    rent(trip, booked, ["2026-12-25T10:00", "2026-12-28T10:00"]);
    const send = (vehicle: Row, until?: string) =>
      trip.refusal("upkeep.send", {
        vehicle: vehicle.id,
        note: "Bakım",
        ...(until === undefined ? {} : { until }),
      });
    expect(send(out)).toBe("CONFLICT");
    expect(send(booked)).toBe("CONFLICT");
    expect(send(booked, "2026-12-01T10:00")).toBe("INVALID");
    expect(send(sold)).toBe("WRONG_STATUS");
    expect(send(booked, "2026-12-24T10:00")).toBeUndefined();
    expect(trip.get(VEHICLE, booked.id)).toMatchObject({
      state: "maintenance",
      status_note: "Bakım",
      status_until: "2026-12-24T10:00",
    });
    trip.call("upkeep.back", { vehicle: booked.id });
    expect(trip.get(VEHICLE, booked.id)).toMatchObject({
      status: "available",
      status_note: null,
      status_until: null,
    });
    for (const vehicle of [booked, out])
      expect(trip.refusal("upkeep.back", { vehicle: vehicle.id })).toBe(
        "WRONG_STATUS"
      );
  });
});
