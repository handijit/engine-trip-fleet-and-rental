import {
  CHARGE_KINDS,
  CHARGE_STATES,
  WANTED_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { SAMPLE } from "../../host/sample";
import { openTrip, price, tl } from "../support/trip";
import type { Trip } from "../support/trip";

type Values = Record<string, unknown>;

/** A report's rows as its page shows them. */
const report = (
  trip: Pick<Trip, "call">,
  id: string,
  filters: Values = {},
  more: Values = {}
): Values[] =>
  trip
    .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id,
      request: { filters, ...more },
    })
    .rows.map(({ values }) => values);
const pick = (rows: readonly Values[], ...keys: string[]): unknown[][] =>
  rows.map((row) => keys.map((key) => row[key]));

const PRICES = [1_200, 1_000, 900, 800, 700] as const;
const ready = () => {
  const rental = openRental();
  rental.prices([[rental.economy, PRICES]]);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const man = rental.driver("Ali Demir");
  const contract = (values: Values = {}) =>
    rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
      ...values,
    });
  return { rental, firm, man, contract };
};
const total = (rows: readonly Values[], key: string): number =>
  rows.reduce((sum, row) => sum + (row[key] as number), 0);

describe("the rental reports", () => {
  it("share a swapped contract's rent between its vehicles, to the kuruş", () => {
    const { rental, contract } = ready();
    const megane = rental.vehicle(rental.economy, { model: "Megane" });
    const { id } = contract({ total: tl(1_000), manualReason: "Eski müşteri" });
    rental.out(id);
    rental.go("2026-12-23T18:00");
    rental.call("rental.swap", {
      contract: id,
      vehicle: megane.id,
      reason: "Arıza",
      from: { km: 40_100, fuel: 8 },
      to: { km: 10_000, fuel: 8 },
    });
    rental.go("2026-12-26T12:00");
    rental.back(id, { km: 10_400 });
    const rows = report(rental, "vehicle-profit", {}, { grouping: null });
    expect(rows.map((row) => row["item"])).toEqual(["Kira", "Kira"]);
    expect(rows.every((row) => (row["income"] as number) > 0)).toBe(true);
    expect(
      Math.abs(total(rows, "income") - Math.round(tl(1_000) / 1.2))
    ).toBeLessThanOrEqual(1);
    // By month: the entries of one vehicle, month and kind stand as one row.
    expect(
      pick(
        report(rental, "vehicle-profit", {}, { grouping: "month" }),
        "month",
        "income"
      )
    ).toEqual([["12.2026", total(rows, "income")]]);
    const profit = rental.call<{ income: number; net: number }>(
      "vehicles.profit",
      { vehicle: megane.id }
    );
    expect(profit.net).toBe(profit.income);
    // Each vehicle's page says its own part of the same rent, and only that.
    const { income } = rental.call<{ income: number }>("vehicles.profit", {
      vehicle: rental.clio.id,
    });
    expect([income, profit.income].toSorted()).toEqual(
      rows.map((row) => row["income"] as number).toSorted()
    );
    expect(
      rental.call("vehicles.profit", {
        vehicle: megane.id,
        from: "2027-01-01",
        to: "2027-01-31",
      })
    ).toEqual({ items: [], income: 0, expense: 0, net: 0 });
    // 22 December 12:00 to 26 December 12:00 is four days, whoever carried the renter.
    rental.go("2026-12-31T12:00");
    const december = { period: { from: "2026-12-01", to: "2027-01-31" } };
    const full = report(rental, "occupancy", december);
    expect(total(full, "rented_days")).toBe(4);
    expect(pick(full, "days")).toEqual([[31], [31]]);
    expect(
      pick(
        report(rental, "occupancy", { ...december, by: "class" }),
        "class_name",
        "vehicles",
        "rentals",
        "rented_days",
        "occupancy"
      )
    ).toEqual([["Ekonomi", 2, 2, 4, 645]]);
    expect(
      pick(
        report(rental, "occupancy", {
          period: { from: "2026-12-26", to: "2026-12-26" },
          by: "class",
        }),
        "rented_days",
        "occupancy"
      )
      // Half a day is shown as one, and is one of the two vehicles' days.
    ).toEqual([[1, 5_000]]);
    expect(
      pick(
        report(rental, "occupancy", { period: { from: null, to: null } }),
        "days"
      )
    ).toEqual([[10], [10]]);
    expect(
      pick(
        report(rental, "occupancy", {
          period: { from: "2027-01-05", to: null },
        }),
        "occupancy"
      )
    ).toEqual([[0], [0]]);
    expect(
      pick(
        report(rental, "rental-income", { has_reason: true }),
        "item",
        "amount",
        "price_reason"
      )
    ).toEqual([["Kira", tl(1_000), "Eski müşteri"]]);
  });

  it("tell the rent, the extras, the charges and the cancellations apart", () => {
    const { rental, contract, firm } = ready();
    const seat = rental.add("rates.extra", {
      name: "Bebek koltuğu",
      per: "day",
      sale_price: price(100),
    });
    const { id, code } = contract({ extras: [{ extra: seat.id, qty: 1 }] });
    rental.out(id);
    rental.go("2026-12-26T12:00");
    rental.back(id, { km: 42_200 });
    const rows = report(
      rental,
      "rental-income",
      {},
      {
        sort: { key: "amount", direction: "desc" },
      }
    );
    const [{ total: owed }] = rental.read<{ total: number }>(
      "SELECT total FROM trip_rental_contract"
    ) as [{ total: number }];
    expect(
      pick(rows, "item", "code", "customer", "class_name", "channel")
    ).toEqual(
      ["Kira", "Ek kalem"].map((item) => [
        item,
        code,
        firm["name"],
        "Ekonomi",
        "Doğrudan",
      ])
    );
    expect(total(rows, "amount")).toBe(owed);
    expect(rows[1]?.["amount"]).toBe(tl(400));
  });

  it("count a long rental by its months and a cancelled one by its cost", () => {
    const { rental, contract } = ready();
    const long = contract({
      kind: "long_term",
      endsAt: "2027-03-22T12:00",
      total: tl(24_000),
    });
    rental.out(long.id);
    const other = rental.vehicle(rental.economy, { model: "Megane" });
    const gone = contract({ vehicle: other.id });
    rental.call("billing.collect", {
      source: rental.contractRef(gone.id),
      amount: tl(1_000),
      method: "card",
    });
    rental.call("rental.contract.cancel", {
      contract: gone.id,
      reason: "Vazgeçti",
      cut: tl(400),
    });
    expect(
      pick(report(rental, "rental-income"), "code", "item", "amount").toSorted()
    ).toEqual([
      [long.code, "Kira", tl(24_000)],
      [gone.code, "İptal bedeli", tl(400)],
    ]);
    // A rental nobody took away is still its vehicle's.
    expect(rental.call("vehicles.profit", { vehicle: other.id })).toMatchObject(
      { income: Math.round(tl(400) / 1.2) }
    );
  });

  it("follow a charge from the road to its payment", () => {
    const { rental, contract } = ready();
    const { id } = contract();
    rental.out(id);
    rental.go("2026-12-24T12:00");
    const toll = rental.add("charges.chargeback", {
      charge_kind: "toll",
      vehicle: rental.clio.id,
      occurred_at: "2026-12-23T09:00",
      amount: tl(120),
    });
    rental.add("charges.chargeback", {
      charge_kind: "traffic_fine",
      vehicle: rental.clio.id,
      occurred_at: "2026-12-01T09:00",
      amount: tl(900),
    });
    expect(
      pick(report(rental, "charges"), "charge_kind", "state_label", "open")
    ).toEqual([
      ["Geçiş ücreti", "Yansıtılacak", 0],
      ["Trafik cezası", "Eşleşmeyen", 0],
    ]);
    rental.call("charges.charge", { charges: [toll.id], fee: tl(12) });
    const owed = () =>
      pick(
        report(rental, "charges", { charge_kind: "Geçiş ücreti" }),
        "state_label",
        "total",
        "collected",
        "open"
      );
    expect(owed()).toEqual([["Tahsil bekliyor", tl(132), 0, tl(132)]]);
    // The toll itself is passed on; the fee over it is what the company earns.
    expect(
      rental.call("vehicles.profit", { vehicle: rental.clio.id })
    ).toMatchObject({
      items: [{ item: "Kira" }, { item: "Yansıtma", income: tl(10) }],
    });
  });

  it("work the occupancy out of the days they show", () => {
    const { rental, contract } = ready();
    const { id } = contract({ endsAt: "2026-12-25T12:00" });
    rental.out(id);
    // Two days and nine hours of ten: two days are shown, and the share is theirs.
    rental.go("2026-12-24T21:00");
    rental.back(id, { km: 40_300 });
    rental.go("2026-12-31T12:00");
    expect(
      pick(
        report(rental, "occupancy", {
          period: { from: "2026-12-22", to: "2026-12-31" },
        }),
        "rented_days",
        "days",
        "occupancy"
      )
    ).toEqual([[2, 10, 2_000]]);
  });

  it("say what is held, and which maintenance waits", () => {
    const { rental, contract } = ready();
    const { id } = contract();
    rental.call("billing.deposit.take", {
      source: rental.contractRef(id),
      kind: "card_hold",
      amount: tl(3_000),
      holdRef: "PRV 1",
      holdExpiresOn: "2026-12-23",
    });
    expect(
      pick(report(rental, "deposits"), "state", "deposit_kind", "held")
    ).toEqual([["Provizyon süresi doluyor", "Kart provizyonu", tl(3_000)]]);
    rental.call("upkeep.plan.set", {
      vehicle: rental.clio.id,
      name: "Periyodik bakım",
      everyMonths: 6,
      everyKm: 10_000,
    });
    expect(
      pick(
        report(rental, "vehicle-documents", { document: "Bakım" }),
        "plate",
        "name",
        "ends_on",
        "next_km"
      )
    ).toEqual([
      [rental.clio["plate"], "Periyodik bakım", "2027-06-22", 50_000],
    ]);
    expect(report(rental, "cash-day")).toEqual([]);
  });
});

describe("the gallery reports", () => {
  it("count a search as sold only by a later sale of what it looks for", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const buy = (more: Values = {}) =>
      g.open(g.bought({ min_price: null, ...more }), buyer, 860_000);
    const look = (model: string) =>
      g.add("wanted.wanted", { customer: buyer.id, make: "Fiat", model });
    const sold = () =>
      Object.fromEntries(
        report(g, "wanted").map((row) => [row["sought"], row["is_sold"]])
      );
    // Bought before they asked.
    buy();
    g.days(1);
    look("Egea");
    look("Doblo");
    expect(Object.values(sold())).toEqual([0, 0]);
    // Of another kind, then given up, then the one looked for.
    buy({ model: "Panda" });
    const given = buy();
    g.call("deals.cancel", { deal: given.id, reason: "Vazgeçti" });
    expect(Object.values(sold())).toEqual([0, 0]);
    buy();
    expect(sold()).toEqual({ "Fiat Egea": 1, "Fiat Doblo": 0 });
  });

  it("leave the gallery what the partner's share does not take", () => {
    const g = openGallery();
    const partner = g.customer("Ortak Kişi");
    const buyer = g.customer("Alan Kişi", { id_no: "10000000146" });
    g.add("wanted.wanted", {
      customer: buyer.id,
      make: "Fiat",
      budget_max: tl(900_000),
    });
    const egea = g.bought({
      ownership: "partnership",
      shares: [{ partner: partner.id, share: 4_000, invested: tl(320_000) }],
      min_price: tl(880_000),
      list_price: tl(890_000),
    });
    expect(pick(report(g, "wanted"), "state", "matches", "is_sold")).toEqual([
      ["Eşleşen var", 1, 0],
    ]);
    g.spend(egea, 10_000);
    g.file(egea);
    expect(
      pick(report(g, "stock"), "capital", "is_aging", "stock_days")
    ).toEqual([[tl(810_000), undefined, 1]]);
    const deal = g.open(egea, buyer, 860_000, {
      below_min_reason: "Peşin ödedi",
    });
    g.deliver(deal);
    expect(
      pick(
        report(g, "sales", { is_below: true }),
        "price",
        "cost",
        "profit",
        "partners",
        "ours",
        "reason"
      )
    ).toEqual([
      [
        tl(860_000),
        tl(810_000),
        tl(50_000),
        tl(20_000),
        tl(30_000),
        "Peşin ödedi",
      ],
    ]);
    expect(
      pick(report(g, "vehicle-profit"), "income", "expense", "net")
    ).toEqual([[tl(860_000), tl(810_000), tl(50_000)]]);
    expect(pick(report(g, "wanted"), "matches", "is_sold")).toEqual([[0, 1]]);
    expect(report(g, "stock", { status: null, is_aging: true })).toEqual([]);
  });
});

describe("a figure shown twice", () => {
  it("is the same on the record's page and in the report", () => {
    const trip = openTrip({ sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const byCode = (rows: readonly Values[], key: string) =>
      new Map(rows.map((row) => [row[key], row]));
    const all = { limit: 500 };

    const sold = byCode(report(trip, "sales", {}, all), "code");
    const deals = trip.list("deals.deal", {
      filters: { stage: ["delivered"] },
      ...all,
    }).rows;
    expect(sold.size).toBe(deals.length);
    for (const deal of deals) {
      const { cost, rows } = trip.call<{
        cost: number;
        rows: { role: string; amount: number }[];
      }>("deals.distribution.preview", { deal: deal.id });
      const line = sold.get(deal["code"]) as Values;
      const partners = rows
        .filter(({ role }) => role === "partner")
        .reduce((sum, { amount }) => sum + amount, 0);
      expect(line).toMatchObject({ price: deal["price"], cost, partners });
      expect(line["ours"]).toBe((deal["price"] as number) - cost - partners);
    }

    const stock = byCode(report(trip, "stock", { status: null }, all), "plate");
    for (const vehicle of trip.list("stock.vehicle", all).rows)
      expect(stock.get(vehicle["plate"])).toMatchObject({
        cost: vehicle["cost"],
        list_price: vehicle["list_price"],
      });

    const profits = byCode(report(trip, "vehicle-profit", {}, all), "plate");
    for (const vehicle of trip.list("vehicles.vehicle", all).rows) {
      const page = trip.call<Values>("vehicles.profit", {
        vehicle: vehicle.id,
        from: "2026-01-01",
        to: "2026-12-31",
      });
      expect(
        profits.get(vehicle["plate"]) ?? { income: 0, expense: 0, net: 0 }
      ).toMatchObject({
        income: page["income"],
        expense: page["expense"],
        net: page["net"],
      });
    }

    const debts = report(trip, "debtors", {}, all);
    const owing = trip
      .list("party.account", all)
      .rows.filter((row) => (row["balance"] as number) > 0);
    const balances = (rows: readonly Values[]) =>
      pick(rows, "code", "balance").toSorted();
    expect(balances(debts)).toEqual(balances(owing));
  }, 60_000);

  it("answer a filter with the rows the whole has of it", () => {
    const trip = openTrip({ sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const year = { period: { from: "2026-01-01", to: "2026-12-31" } };
    const ask = (filters: Values = {}): Values[] =>
      report(
        trip,
        "charges",
        { ...year, ...filters },
        { grouping: null, limit: 200 }
      );
    const whole = ask();
    const seen = (column: string, labels: readonly string[]): number =>
      labels.filter((label) => {
        const rows = whole.filter((row) => row[column] === label);
        const key = column === "state_label" ? "state" : column;
        expect(ask({ [key]: label }), label).toEqual(rows);
        return rows.length > 0;
      }).length;
    // Those the sample has none of are asked too: they answer with no row.
    expect(
      seen(
        "state_label",
        CHARGE_STATES.map(({ label }) => label)
      )
    ).toBeGreaterThan(2);
    expect(
      seen(
        "charge_kind",
        CHARGE_KINDS.map(({ label }) => label)
      )
    ).toBeGreaterThan(1);
  }, 60_000);

  it.each([
    ["charges.chargeback", CHARGE_STATES],
    ["wanted.wanted", WANTED_STATES],
  ] as const)(
    "answer a filter of the list %s with the rows the whole has of it",
    (channel, states) => {
      const trip = openTrip({ sector: { sample: SAMPLE } });
      trip.call("sample.load");
      const { rows } = trip.list(channel, { limit: 200 });
      const found = states.filter(({ value }) => {
        const those = rows.filter(({ state }) => state === value);
        const filters = { state: [value] };
        expect(trip.list(channel, { limit: 200, filters }).rows, value).toEqual(
          those
        );
        return those.length > 0;
      });
      expect(found.length).toBeGreaterThan(2);
    },
    60_000
  );
});
