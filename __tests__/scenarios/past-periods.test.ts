// The standing guard of the past: every report asked by a period says of a day, and of its month up
// to it, the same after what is done two days later. A new report with a period is walked by itself;
// one that is a list of work, not of a period, is named here with why.
import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

/** Lists of what is to be done: a row says how it stands today, its day only finds it. */
const WORK_LISTS: Readonly<Record<string, string>> = {
  charges: "a toll or a fine by the road's day, as it stands today",
  deposits: "a deposit by the day it was taken, as it stands today",
  wanted: "a search by the day it was asked, as it stands today",
};
const D = "2026-12-31";
const LATER = "2027-01-02";

type Definition = {
  readonly id: string;
  readonly filters: readonly {
    readonly key: string;
    readonly type: string;
    readonly options?: readonly { readonly value: string }[];
  }[];
  readonly groupings?: readonly { readonly key: string }[];
};
/** What every report of a period says of one, each of its rows and by each of its groupings. */
const saidOf = (
  { call }: Pick<Trip, "call">,
  from: string,
  to: string
): Record<string, Values[]> => {
  const said: Record<string, Values[]> = {};
  const reports = call<{ reports: readonly { id: string }[] }[]>(
    "dashboard.report.list"
  ).flatMap((group) => group.reports);
  for (const { id } of reports) {
    const {
      definition: { filters, groupings = [] },
    } = call<{ definition: Definition }>("dashboard.report.get", { id });
    const period = filters.find(({ type }) => type === "dateRange")?.key;
    if (period === undefined || WORK_LISTS[id] !== undefined) continue;
    const by = filters.find(({ key }) => key === "by")?.options ?? [];
    for (const grouping of [null, ...groupings.map(({ key }) => key)])
      for (const way of [null, ...by.map(({ value }) => value)])
        said[[id, grouping, way].join(" ")] = call<{
          rows: { values: Values }[];
        }>("dashboard.report.page", {
          id,
          request: {
            filters: {
              [period]: { from, to },
              ...(way === null ? {} : { by: way }),
            },
            grouping,
            limit: 500,
          },
        }).rows.map(({ values }) => values);
  }
  return said;
};
const pastOf = (trip: Pick<Trip, "call">, day = D) => ({
  day: saidOf(trip, day, day),
  month: saidOf(trip, `${day.slice(0, 7)}-01`, day),
});

/** A company's rental of ten days from 31 December noon, for 10.000 TL: 8.333,33 without VAT. */
const rented = (more: Values = {}) => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const cars = [1, 2].map(() => rental.vehicle(rental.economy)) as [Row, Row];
  rental.go(`${D}T12:00`);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const man = rental.driver("Ali Demir");
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: man.id }],
    startsAt: `${D}T12:00`,
    endsAt: "2027-01-10T12:00",
    total: tl(10_000),
    manualReason: "Anlaşma",
    ...more,
  });
  rental.out(id);
  const swap = (to: Row): void => {
    rental.call("rental.swap", {
      contract: id,
      vehicle: to.id,
      reason: "Arıza",
      from: { km: 40_000, fuel: 8 },
      to: { km: 40_000, fuel: 8 },
    });
  };
  const extend = (endsAt: string, lira: number): void => {
    rental.call("rental.extend", {
      contract: id,
      endsAt,
      ...(lira === 0 ? {} : { total: tl(lira), manualReason: "Uzadı" }),
    });
  };
  /** Each vehicle's rent in a period, without VAT. */
  const rentOf = (from: string, to = from): Record<string, number> => {
    const rent: Record<string, number> = {};
    for (const { income, item, plate } of saidOf(rental, from, to)[
      "vehicle-profit  "
    ] as Values[])
      if (item === "Kira")
        rent[plate as string] =
          (rent[plate as string] ?? 0) + (income as number);
    return rent;
  };
  const plates = [rental.clio, ...cars].map(
    (car) => car["plate"] as string
  ) as [string, string, string];
  return { ...rental, cars, extend, firm, id, man, plates, rentOf, swap };
};
type Rented = ReturnType<typeof rented>;

describe("the rent of a swapped contract", () => {
  it("leaves December as it was; what goes to the other vehicle is January's", () => {
    const w = rented();
    const [clio, megane] = w.plates;
    const was = pastOf(w);
    expect(w.rentOf(D)).toEqual({ [clio]: 833_333 });
    w.go(`${LATER}T12:00`);
    w.swap(w.cars[0]);
    expect(pastOf(w)).toEqual(was);
    // Two of the ten days were the first one's.
    expect(w.rentOf(LATER)).toEqual({ [clio]: -666_666, [megane]: 666_666 });
    expect(w.rentOf(D, LATER)).toEqual({ [clio]: 166_667, [megane]: 666_666 });
    // Each vehicle's own page says the same.
    const page = (vehicle: Row, from: string, to: string): number =>
      w.call<{ income: number }>("vehicles.profit", {
        vehicle: vehicle.id,
        from,
        to,
      }).income;
    expect([
      page(w.clio, D, D),
      page(w.clio, LATER, LATER),
      page(w.cars[0], LATER, LATER),
    ]).toEqual([833_333, -666_666, 666_666]);
  });

  // What each step leaves is told by the minutes; the days before each step stay as they were.
  const STEPS: Readonly<
    Record<
      string,
      {
        readonly more?: Values;
        readonly steps: readonly (readonly [string, (w: Rented) => void])[];
        /** What each vehicle has in the end, over all the days; each debt is shared to the kuruş by itself. */
        readonly shares: readonly number[];
      }
    >
  > = {
    "back late": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-12T12:00", (w) => void w.back(w.id)],
      ],
      shares: [138_889, 694_444],
    },
    "back early, its rent cut on a later day": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-04T12:00", (w) => void w.back(w.id)],
        [
          "2027-01-06T12:00",
          (w) =>
            void w.call("rental.return.close", {
              contract: w.id,
              rentCut: { amount: tl(4_000), reason: "Erken iade" },
            }),
        ],
      ],
      shares: [250_001, 249_999],
    },
    "swapped twice": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-05T12:00", (w) => w.swap(w.cars[1])],
        ["2027-01-10T12:00", (w) => void w.back(w.id)],
      ],
      shares: [166_667, 250_000, 416_666],
    },
    "swapped and given the first one again": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-05T12:00", (w) => w.swap(w.clio)],
        ["2027-01-10T12:00", (w) => void w.back(w.id)],
      ],
      shares: [583_333, 250_000],
    },
    "swapped on the day it was given": {
      steps: [
        [`${D}T18:00`, (w) => w.swap(w.cars[0])],
        ["2027-01-10T12:00", (w) => void w.back(w.id)],
      ],
      shares: [20_833, 812_500],
    },
    "swapped and back in the minute it was given": {
      steps: [
        [`${D}T12:00`, (w) => w.swap(w.cars[0])],
        [`${D}T12:00`, (w) => void w.back(w.id)],
      ],
      shares: [833_333],
    },
    "swapped twice in one day": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-02T18:00", (w) => w.swap(w.cars[1])],
        ["2027-01-10T12:00", (w) => void w.back(w.id)],
      ],
      shares: [166_667, 20_833, 645_833],
    },
    "extended for more": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-04T12:00", (w) => w.extend("2027-01-20T12:00", 20_000)],
        ["2027-01-20T12:00", (w) => void w.back(w.id)],
      ],
      shares: [166_666, 1_500_000],
    },
    "extended for the same price": {
      steps: [
        ["2027-01-02T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-04T12:00", (w) => w.extend("2027-01-20T12:00", 10_000)],
        ["2027-01-20T12:00", (w) => void w.back(w.id)],
      ],
      shares: [83_333, 750_000],
    },
    "extended before it was swapped": {
      steps: [
        ["2027-01-02T12:00", (w) => w.extend("2027-01-20T12:00", 20_000)],
        ["2027-01-04T12:00", (w) => w.swap(w.cars[0])],
        ["2027-01-20T12:00", (w) => void w.back(w.id)],
      ],
      shares: [333_334, 1_333_332],
    },
    // 31 days a month: the first from 31 December to 30 January, the next to 27 February.
    "of months": {
      more: {
        kind: "long_term",
        endsAt: "2027-12-31T12:00",
        total: tl(31_000),
      },
      steps: [
        ["2027-01-10T00:00", (w) => w.swap(w.cars[0])],
        ["2027-01-31T12:00", (w) => void w.call("rental.longTerm.accrue")],
        ["2027-02-10T12:00", (w) => w.extend("2028-01-31T12:00", 0)],
      ],
      shares: [],
    },
  };
  it.each(Object.entries(STEPS))(
    "%s: each step is of its own day",
    (_, { more, steps, shares }) => {
      const w = rented(more);
      const said = new Map<string, ReturnType<typeof pastOf>>();
      let before = D;
      for (const [at, step] of steps) {
        const day = at.slice(0, 10);
        w.go(at);
        if (day !== before) said.set(before, pastOf(w, before));
        before = day;
        const gross = (): number =>
          (saidOf(w, D, "2028-12-31")["rental-income  "] ?? []).reduce(
            (sum, { amount }) => sum + (amount as number),
            0
          );
        step(w);
        for (const [past, was] of said) expect(pastOf(w, past)).toEqual(was);
        // What is moved is moved whole: the vehicles have the rent between them.
        const rent = Object.values(w.rentOf(D, "2028-12-31")).reduce(
          (sum, part) => sum + part,
          0
        );
        expect(Math.abs(rent - gross() / 1.2)).toBeLessThan(2);
      }
      if (shares.length > 0) {
        const parts = w.rentOf(D, "2028-12-31");
        expect(
          w.plates.slice(0, shares.length).map((plate) => parts[plate])
        ).toEqual(shares);
      }
    }
  );

  it("of months: a month is of the vehicles that were out in it", () => {
    const w = rented({
      kind: "long_term",
      endsAt: "2027-12-31T12:00",
      total: tl(31_000),
    });
    const [clio, megane] = w.plates;
    w.go("2027-01-10T00:00");
    w.swap(w.cars[0]);
    const { [clio]: left = 0, [megane]: got = 0 } = w.rentOf("2027-01-10");
    expect(left).toBe(-got);
    expect(got).toBeGreaterThan(0);
    w.go("2027-01-31T12:00");
    w.call("rental.longTerm.accrue");
    // The next month is wholly the second one's; the first has no line of nought.
    expect(Object.keys(w.rentOf("2027-01-31"))).toEqual([megane]);
  });
});

/** What is done on a day, and two days later. */
type Later = {
  readonly on: () => void;
  readonly after: () => void;
};
/** The day and its month say the same after what is done two days later. */
const staysOf = (
  trip: Pick<Trip, "call"> & { readonly go: (at: string) => void },
  { on, after }: Later
): void => {
  on();
  trip.go(`${LATER}T12:00`);
  const was = pastOf(trip);
  after();
  expect(pastOf(trip)).toEqual(was);
};

describe("what is done with a reservation or a deposit two days later", () => {
  const reserved = () => {
    const w = rented();
    const row = w.add("rental.reservation", {
      contact_name: "Demir Ltd.",
      phone: w.firm["phone"],
      customer: w.firm.id,
      vehicle_class: w.economy.id,
      pickup_at: "2027-01-02T09:00",
      return_at: "2027-01-05T09:00",
      channel: "web",
    });
    const source = { type: "trip.reservation", id: row.id };
    w.call("billing.collect", { source, amount: tl(2_000), method: "cash" });
    return { ...w, row };
  };
  it.each(["cancel", "noShow"])("a reservation ends with a cut: %s", (how) => {
    const w = reserved();
    staysOf(w, {
      on: () => undefined,
      after: () => {
        w.call(`rental.reservation.${how}`, {
          reservation: w.row.id,
          reason: "Vazgeçti",
          cut: tl(500),
        });
      },
    });
    // What was kept is the income of the day it was kept.
    const kept = saidOf(w, LATER, LATER)["rental-income  "] ?? [];
    expect(kept.map(({ amount }) => amount)).toEqual([tl(500)]);
  });

  const HOLD = {
    kind: "card_hold",
    holdRef: "PRV 1",
    holdExpiresOn: "2027-01-20",
  };
  const taken = (values: Values) => {
    const w = rented();
    const { deposit } = w.call<{ deposit: string }>("billing.deposit.take", {
      source: w.contractRef(w.id),
      amount: tl(1_000),
      ...values,
    });
    const call = (channel: string, more: Values): void =>
      void w.call(`billing.deposit.${channel}`, { deposit, ...more });
    return { ...w, deposit: call };
  };
  it("a card's hold let go", () => {
    const w = taken(HOLD);
    staysOf(w, {
      on: () => undefined,
      after: () => {
        w.deposit("release", {});
      },
    });
  });
  it.each([
    ["a card's hold", HOLD],
    ["cash", { kind: "cash" }],
  ])("a cut of %s taken back", (_, values) => {
    const w = taken(values);
    staysOf(w, {
      on: () => {
        w.deposit("capture", { amount: tl(300), reason: "Kira" });
      },
      after: () => {
        w.deposit("reverse", { reason: "Yanlış" });
      },
    });
  });
});

describe("what is done in a gallery two days later", () => {
  const open = () => {
    const g = openGallery();
    const go = (at: string): void => {
      g.clock.now = Date.parse(`${at}:00+03:00`);
    };
    go(`${D}T12:00`);
    const buyer = g.customer("Bekleyen Kişi");
    const wanted = g.add("wanted.wanted", {
      customer: buyer.id,
      make: "Fiat",
      model: "Egea",
    });
    return { ...g, buyer, go, wanted };
  };
  it("a wanted vehicle is let go", () => {
    const w = open();
    staysOf(w, {
      on: () => undefined,
      after: () => {
        w.call("wanted.close", { wanted: w.wanted.id, reason: "Vazgeçti" });
      },
    });
  });
  it("a wanted vehicle comes in and is sold", () => {
    const w = open();
    staysOf(w, {
      on: () => undefined,
      after: () => {
        const egea = w.bought();
        w.file(egea);
        w.open(egea, w.buyer, 900_000);
      },
    });
  });
});
