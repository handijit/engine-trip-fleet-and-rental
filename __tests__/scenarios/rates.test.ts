import { describe, expect, it, vi } from "vitest";

import { DAY, insert, openTrip, price, rent, tl } from "../support/trip";
import type { Row, Trip } from "../support/trip";

const CLASS = "rates.vehicle-class";
const EXTRA = "rates.extra";
const PRICE = "rates.price";

type Line = {
  classId: string;
  season: string | null;
  prices: (number | null)[];
  weekend: number | null;
};
type Shown = {
  id: string;
  version: number;
  effectiveFrom: string;
  lines: Line[];
};
type Tariff = {
  current: Shown | null;
  draft: Shown | null;
  history: { effectiveFrom: string; publishedAt: string }[];
};

const line = (
  kind: Row,
  season: string | null,
  prices: readonly (number | null)[],
  weekend: number | null = null
): Line => ({
  classId: kind.id,
  season,
  prices: prices.map((lira) => (lira === null ? null : tl(lira))),
  weekend: weekend === null ? null : tl(weekend),
});
const tariff = (trip: Trip): Tariff => trip.call<Tariff>("rates.tariff.read");
const save = (trip: Trip, lines: readonly Line[], effectiveFrom = DAY): Shown =>
  trip.call<Shown>("rates.tariff.save", {
    effectiveFrom,
    version: tariff(trip).draft?.version ?? null,
    lines,
  });
const publish = (trip: Trip): void => {
  const { id, version } = tariff(trip).draft as Shown;
  trip.call("rates.tariff.publish", { revision: id, version });
};
const SUMMER = {
  code: "yaz",
  name: "Yaz",
  from: "06-01",
  to: "08-31",
};

/** A class with a general price and a season's. */
const priced = () => {
  const trip = openTrip();
  const economy = trip.vehicleClass("Ekonomi");
  trip.setting("rates.seasons", [SUMMER]);
  save(trip, [
    line(economy, null, [1_000, 900, 800, 700, 600], 200),
    line(economy, "yaz", [1_500, 1_400, 1_300, 1_200, 1_100]),
  ]);
  publish(trip);
  const quote = (startsAt: string, endsAt: string, extras: object[] = []) =>
    trip.call<{
      days: number;
      tier: string;
      rental: number;
      total: number;
      breakdown: { season: string | null; amount: number; weekend: number }[];
      extras: { name: string; amount: number }[];
    }>("rates.quote", {
      vehicleClass: economy.id,
      startsAt,
      endsAt,
      extras,
    });
  return { trip, economy, quote };
};

describe("a vehicle class", () => {
  it("has a code of its own and stays while something is of it", () => {
    const trip = openTrip();
    const economy = trip.vehicleClass("Ekonomi", {
      transmission: "manual",
      deposit_amount: tl(5_000),
    });
    expect(economy).toMatchObject({
      code: "Eko",
      min_driver_age: 21,
      min_licence_years: 1,
      active: true,
      vehicle_count: 0,
    });
    expect(trip.refusal(`${CLASS}:save`, { code: "EKO", name: "Başka" })).toBe(
      "CONFLICT"
    );
    expect(
      trip.change(CLASS, economy, {
        active: false,
        transmission: null,
        deposit_amount: null,
      })
    ).toMatchObject({ active: false, transmission: null });
    const names = (active: boolean) =>
      trip.list(CLASS, { filters: { active } }).total;
    expect([names(true), names(false)]).toEqual([0, 1]);
    const [used, booked, listed] = ["Orta", "Üst", "SUV"].map((name) =>
      trip.vehicleClass(name)
    ) as [Row, Row, Row];
    trip.vehicle(used);
    insert(trip, "trip_reservation", {
      code: "R1",
      code_key: "R1",
      contact_name: "Veli",
      class_id: booked.id,
      pickup_at: "2027-01-01T10:00",
      return_at: "2027-01-02T10:00",
      channel: "phone",
      status: "confirmed",
    });
    save(trip, [line(listed, null, [1, 1, 1, 1, 1])]);
    for (const row of [used, booked, listed])
      expect(trip.remove(CLASS, row)).toBe("CONFLICT");
    const { version } = trip.get(CLASS, economy.id);
    expect(trip.remove(CLASS, economy)).toBeUndefined();
    trip.call(`${CLASS}:restore`, { id: economy.id, version: version + 1 });
    expect(trip.get(CLASS, economy.id)).toMatchObject({ name: "Ekonomi" });
  });

  it("comes ready once, with the extras out of use until they are priced", () => {
    const trip = openTrip();
    expect(trip.call("rates.setup")).toEqual({ classes: 5, extras: 4 });
    expect(trip.call("rates.setup")).toEqual({ classes: 0, extras: 0 });
    expect(
      trip.list(EXTRA).rows.map((row) => [row["name"], row["per"]])
    ).toEqual([
      ["Bebek koltuğu", "day"],
      ["Ek sürücü", "day"],
      ["Navigasyon", "day"],
      ["Tek yön farkı", "rental"],
    ]);
    expect(trip.list(EXTRA, { filters: { active: true } }).total).toBe(0);
  });
});

describe("what a rental costs", () => {
  it("takes the step of the whole rental, and the weekend only of a short one", () => {
    const { quote } = priced();
    // Friday to Monday: 3 days, two of them the weekend.
    expect(quote("2026-12-25T10:00", "2026-12-28T11:30")).toMatchObject({
      days: 3,
      tier: "1–3 gün",
      rental: tl(3 * 1_000 + 2 * 200),
      total: tl(3_400),
    });
    expect(quote("2026-12-25T10:00", "2026-12-28T12:01")).toMatchObject({
      days: 4,
      tier: "4–6 gün",
      rental: tl(3_600),
    });
    expect(quote("2027-01-01T10:00", "2027-01-31T10:00").rental).toBe(
      tl(30 * 600)
    );
  });

  it("prices each day in its own season", () => {
    const { quote } = priced();
    const { breakdown, rental } = quote("2027-05-30T10:00", "2027-06-03T10:00");
    expect(breakdown.map(({ season }) => season)).toEqual([
      null,
      null,
      "Yaz",
      "Yaz",
    ]);
    expect(rental).toBe(tl(2 * 900 + 2 * 1_400));
  });

  it("adds the extras by the day or by the rental", () => {
    const { trip, quote } = priced();
    const seat = trip.add(EXTRA, {
      name: "Bebek koltuğu",
      sale_price: price(100),
      per: "day",
      vat_rate: 2_000,
    });
    const oneWay = trip.add(EXTRA, {
      name: "Tek yön farkı",
      sale_price: price(1_500),
      per: "rental",
      vat_rate: 2_000,
    });
    const { extras, total } = quote("2026-12-22T10:00", "2026-12-24T10:00", [
      { extra: seat.id, qty: 2 },
      { extra: oneWay.id, qty: 1 },
    ]);
    expect(extras.map(({ name, amount }) => [name, amount])).toEqual([
      ["Bebek koltuğu", tl(400)],
      ["Tek yön farkı", tl(1_500)],
    ]);
    expect(total).toBe(tl(2_000 + 1_900));
    expect(
      trip.change(EXTRA, seat, { per: "rental", active: false })
    ).toMatchObject({ per: "rental", active: false });
  });

  it("does not call a fault a missing price", () => {
    const { trip, quote } = priced();
    vi.spyOn(trip.engine().services.pricing, "quoteDays").mockImplementation(
      () => {
        throw new TypeError("disk");
      }
    );
    expect(() => quote("2026-12-25T10:00", "2026-12-28T10:00")).toThrow("disk");
  });

  it("says what is missing", () => {
    const { trip, economy } = priced();
    const other = trip.vehicleClass("Orta");
    const refused = (input: object) => trip.refusal("rates.quote", input);
    const range = { startsAt: "2026-12-22T10:00", endsAt: "2026-12-24T10:00" };
    expect(refused({ vehicleClass: other.id, ...range })).toBe("INVALID");
    expect(
      refused({
        vehicleClass: economy.id,
        startsAt: range.endsAt,
        endsAt: range.startsAt,
      })
    ).toBe("INVALID");
    expect(
      refused({
        vehicleClass: economy.id,
        ...range,
        extras: [{ extra: "yok", qty: 1 }],
      })
    ).toBe("NOT_FOUND");
    const empty = openTrip();
    expect(
      empty.refusal("rates.quote", {
        vehicleClass: empty.vehicleClass("Orta").id,
        ...range,
      })
    ).toBe("INVALID");
  });
});

describe("the price list", () => {
  it("is a draft until it is published, and one published stays as it was", () => {
    const trip = openTrip();
    const economy = trip.vehicleClass("Ekonomi");
    expect(tariff(trip)).toMatchObject({
      current: null,
      draft: null,
      history: [],
    });
    const first = [line(economy, null, [1_000, null, null, null, null])];
    save(trip, first);
    expect(tariff(trip)).toMatchObject({
      current: null,
      draft: { lines: first },
    });
    publish(trip);
    save(
      trip,
      [line(economy, null, [1_100, 1_000, null, null, null])],
      "2027-01-01"
    );
    const now = tariff(trip);
    expect(now.current?.lines).toEqual(first);
    expect(now.draft).toMatchObject({ effectiveFrom: "2027-01-01" });
    expect(now.history).toHaveLength(1);
    expect(
      trip.refusal("rates.tariff.save", {
        effectiveFrom: "2027-01-01",
        version: null,
        lines: first,
      })
    ).toBe("CONFLICT");
    const { id, version } = now.draft as Shown;
    trip.call("rates.tariff.discard", { revision: id, version });
    expect(tariff(trip).draft).toBeNull();
    expect(
      trip.refusal("rates.tariff.save", {
        effectiveFrom: "2027-01-01",
        lines: [...first, ...first],
      })
    ).toBe("INVALID");
  });

  it("put right the same day is in force at once", () => {
    const trip = openTrip();
    const economy = trip.vehicleClass("Ekonomi");
    const priceOf = (lira: number) => [
      line(economy, null, [lira, null, null, null, null]),
    ];
    // 10.000 typed for 1.000.
    save(trip, priceOf(10_000));
    publish(trip);
    save(trip, priceOf(1_000));
    expect(tariff(trip).draft).toMatchObject({ effectiveFrom: DAY });
    publish(trip);
    const now = tariff(trip);
    expect(now.current).toMatchObject({
      effectiveFrom: DAY,
      lines: priceOf(1_000),
    });
    expect(now.draft).toBeNull();
    expect(
      trip.call<{ total: number }>("rates.quote", {
        vehicleClass: economy.id,
        startsAt: `${DAY}T12:00`,
        endsAt: "2026-12-24T12:00",
      }).total
    ).toBe(tl(2_000));
  });

  it("rises as a whole, by a rate or an amount, for some classes and seasons", () => {
    const { trip, economy } = priced();
    const raise = {
      change: { kind: "percent", percent: 1_000 },
      step: 1_000,
      effectiveFrom: "2027-01-01",
    };
    expect(
      trip.call<{ raised: Row[] }>("rates.tariff.raisePreview", raise).raised
    ).toHaveLength(11);
    trip.call("rates.tariff.bulkRaise", raise);
    expect(tariff(trip).draft?.lines).toEqual([
      line(economy, null, [1_100, 990, 880, 770, 660], 220),
      line(economy, "yaz", [1_650, 1_540, 1_430, 1_320, 1_210]),
    ]);
    // The second rise is over the draft, for one season.
    trip.call("rates.tariff.bulkRaise", {
      ...raise,
      change: { kind: "amount", amount: tl(50) },
      classes: [economy.id],
      seasons: ["yaz"],
    });
    expect(tariff(trip).draft?.lines[1]?.prices[0]).toBe(tl(1_700));
    expect(tariff(trip).draft?.lines[0]?.prices[0]).toBe(tl(1_100));
    expect(tariff(trip).current?.lines[0]?.prices[0]).toBe(tl(1_000));
    expect(openTrip().refusal("rates.tariff.raisePreview", raise)).toBe(
      "NOT_FOUND"
    );
    for (const change of [
      { kind: "percent", percent: 0 },
      { kind: "amount", amount: 0 },
    ])
      expect(trip.refusal("rates.tariff.bulkRaise", { ...raise, change })).toBe(
        "INVALID"
      );
  });

  it("goes out to Excel and comes back into the draft", () => {
    const { trip, economy } = priced();
    const rows = trip.list(PRICE).rows;
    expect(rows.map((row) => row["label"])).toEqual([
      "Ekonomi",
      "Ekonomi · Yaz",
    ]);
    expect(trip.list(PRICE, { search: "yaz" }).total).toBe(1);
    const request = {
      fileName: "fiyat.xlsx",
      rows: [
        ["Ekonomi", "", 1_050],
        ["Ekonomi", "YAZ", 1_600],
        ["Ekonomi", "Kış", 1_600],
      ],
      mapping: { vehicle_class: 0, season: 1, days_1: 2 },
    };
    expect(trip.answer(`${PRICE}:import-preview`, request)).toMatchObject({
      createCount: 2,
      errorCount: 1,
    });
    const { batchId } = trip.answer<{ batchId: number }>(
      `${PRICE}:import-commit`,
      { ...request, rows: request.rows.slice(0, 2) }
    );
    expect(tariff(trip).draft?.lines).toEqual([
      line(economy, null, [1_050, null, null, null, null]),
      line(economy, "yaz", [1_600, null, null, null, null]),
    ]);
    trip.answer(`${PRICE}:import-undo`, batchId);
    expect(tariff(trip).draft).toBeNull();
  });

  it("leaves nothing of a first line taken back, and takes one in force out by a draft", () => {
    const trip = openTrip();
    const economy = trip.vehicleClass("Ekonomi");
    const bring = (days1: number) =>
      trip.answer<{ batchId: number }>(`${PRICE}:import-commit`, {
        fileName: "fiyat.xlsx",
        rows: [["Ekonomi", days1]],
        mapping: { vehicle_class: 0, days_1: 1 },
      }).batchId;
    trip.answer(`${PRICE}:import-undo`, bring(1_000));
    expect(tariff(trip)).toMatchObject({ draft: null, current: null });
    expect(trip.engine().record("rental_price").get("yok")).toBeNull();
    save(trip, [
      line(economy, null, [1_000, null, null, null, null]),
      line(economy, "yaz", [1_500, null, null, null, null]),
    ]);
    publish(trip);
    const [general] = trip.list(PRICE).rows as [Row];
    trip.engine().record("rental_price").remove(general, general);
    expect(tariff(trip).draft?.lines).toHaveLength(1);
  });

  it("takes an imported line back to what the list in force says", () => {
    const { trip, economy } = priced();
    const bring = (...rows: unknown[][]) =>
      trip.answer<{ batchId: number }>(`${PRICE}:import-commit`, {
        fileName: "fiyat.xlsx",
        rows,
        mapping: { vehicle_class: 0, season: 1, days_1: 2 },
      }).batchId;
    const general = bring(["Ekonomi", "", 1_050]);
    const summer = bring(["Ekonomi", "Yaz", 1_600]);
    trip.answer(`${PRICE}:import-undo`, general);
    expect(tariff(trip).draft).toMatchObject({
      effectiveFrom: "2026-12-22",
      lines: [
        line(economy, "yaz", [1_600, null, null, null, null]),
        line(economy, null, [1_000, 900, 800, 700, 600], 200),
      ],
    });
    trip.answer(`${PRICE}:import-undo`, summer);
    expect(tariff(trip).draft).toBeNull();
    // A season that is gone is read by its code.
    trip.setting("rates.seasons", []);
    expect(trip.list(PRICE).rows[1]?.["label"]).toBe("Ekonomi · yaz");
    trip.days(3);
    bring(["Ekonomi", "", 1_050]);
    expect(tariff(trip).draft?.effectiveFrom).toBe("2026-12-25");
  });
});

describe("the fleet as the availability rules read it", () => {
  it("gives a class's vehicles and what meets a range", () => {
    const trip = openTrip();
    const economy = trip.vehicleClass("Ekonomi");
    const [out, free, sold] = [
      trip.vehicle(economy, { plate: "34 AB 100" }),
      trip.vehicle(economy, { plate: "34 AB 200" }),
      trip.vehicle(economy, { plate: "34 AB 300", status: "sold" }),
    ];
    rent(trip, out, ["2026-12-20T10:00", "2026-12-21T10:00"], "out");
    rent(trip, free, ["2027-01-02T10:00", "2027-01-05T10:00"]);
    insert(trip, "trip_reservation", {
      code: "R1",
      code_key: "R1",
      contact_name: "Veli",
      class_id: economy.id,
      pickup_at: "2026-12-25T10:00",
      return_at: "2026-12-27T10:00",
      channel: "phone",
      status: "confirmed",
    });
    const { fleet } = trip.engine();
    const plan = fleet.planOf(economy.id, {
      startsAt: "2026-12-26T10:00",
      endsAt: "2026-12-28T10:00",
    });
    expect(plan.now).toBe("2026-12-22T12:00");
    expect(plan.vehicles.map(({ id }) => id)).toEqual([out.id, free.id]);
    expect(sold["status"]).toBe("sold");
    // One late since the 21st, one booked for the class without a plate.
    expect(
      plan.bookings.map(({ vehicleId, isOut }) => [vehicleId, isOut])
    ).toEqual([
      [out.id, true],
      [null, false],
    ]);
    expect(
      fleet
        .linesOf(free.id, {
          startsAt: "2027-01-01T00:00",
          endsAt: "2027-01-03T00:00",
        })
        .map(({ startsAt }) => startsAt)
    ).toEqual(["2027-01-02T10:00"]);
  });
});
