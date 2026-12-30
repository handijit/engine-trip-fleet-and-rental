// What is changed or taken back on a later day is written on that day, everywhere alike: the
// reports, the account's statement and what was open on the days before stay as they were.
import { DatabaseSync } from "node:sqlite";

import { openItemsOnSql } from "@handijitcom/domain-party";
import { describe, expect, it, vi } from "vitest";

import { omit } from "@handijitcom/engine-trip-fleet-and-rental";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

const REPORTS = [
  "rental-income",
  "vehicle-profit",
  "vehicle-expenses",
  "sales",
  "cash-day",
];
const reportOf = (
  { call }: Pick<Trip, "call">,
  id: string,
  from: string,
  to: string
): Values[] =>
  call<{ rows: { values: Values }[] }>("dashboard.report.page", {
    id,
    request: { filters: { period: { from, to } } },
  }).rows.map(({ values }) => values);
/** What an account owed at a day's end, by its open items: ours below nought. */
const owedOn = (trip: Pick<Trip, "engine">, who: Row, day: string): number =>
  (
    trip
      .engine()
      .data.db.prepare(
        `SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN open_amount ELSE -open_amount END), 0) AS owed
       FROM ${openItemsOnSql("?")} WHERE account_id = ?`
      )
      .get(day, who.id) as { owed: number }
  ).owed;
type Statement = {
  closing: number;
  rows: {
    date: string;
    debit: number;
    credit: number;
    description: string;
    label: string;
  }[];
};
const statementOf = (
  { call }: Pick<Trip, "call">,
  who: Row,
  more: Values = {}
): Statement => call("party.account.statement", { customer: who.id, ...more });
const linesOf = (trip: Pick<Trip, "call">, who: Row): unknown[] =>
  statementOf(trip, who).rows.map(({ date, debit, credit }) => [
    date,
    debit - credit,
  ]);
/** All that is said of the days up to one, the accounts' among it. */
const booksOf = (
  trip: Pick<Trip, "call" | "engine">,
  day: string,
  who: Row[]
) => ({
  reports: REPORTS.map((id) => reportOf(trip, id, "2026-01-01", day)),
  owed: who.map((one) => owedOn(trip, one, day)),
  // The days of a rental are said as they are now; what it moved is not said again.
  statements: who.map((one) => {
    const { rows, ...sums } = statementOf(trip, one, { to: day });
    return {
      ...sums,
      rows: rows.map((row) => omit(row, "description", "label")),
    };
  }),
});
/** Each account's balance is its statement's and its open items' of today. */
const agree = (trip: Trip, who: Row[]): void => {
  const today = trip.today().day;
  for (const one of who)
    expect([statementOf(trip, one).closing, owedOn(trip, one, today)]).toEqual([
      trip.balance(one),
      trip.balance(one),
    ]);
};
const on = (
  trip: Pick<Trip, "call">,
  id: string,
  day: string,
  ...keys: string[]
) =>
  reportOf(trip, id, day, day)
    .map((row) => keys.map((key) => row[key]))
    .toSorted();

/** A company's rental from 22 December to 5 January, for 10.000 TL. */
const rented = (more: Values = {}) => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    startsAt: "2026-12-22T12:00",
    endsAt: "2027-01-05T12:00",
    total: tl(10_000),
    manualReason: "Anlaşma",
    ...more,
  });
  rental.out(id);
  return { ...rental, firm, id };
};

describe("a rental", () => {
  it("extended in January leaves December's 10.000; the 4.000 more is January's", () => {
    const w = rented();
    expect(on(w, "rental-income", "2026-12-22", "item", "amount")).toEqual([
      ["Kira", tl(10_000)],
    ]);
    const was = booksOf(w, "2027-01-02", [w.firm]);
    expect(was.owed).toEqual([tl(10_000)]);
    w.go("2027-01-03T12:00");
    w.call("rental.extend", {
      contract: w.id,
      endsAt: "2027-01-09T12:00",
      total: tl(14_000),
      manualReason: "Uzadı",
    });
    expect(booksOf(w, "2027-01-02", [w.firm])).toEqual(was);
    expect(
      on(w, "rental-income", "2027-01-03", "item", "amount", "price_reason")
    ).toEqual([["Kira", tl(4_000), "Uzadı"]]);
    expect(on(w, "vehicle-profit", "2027-01-03", "income")).toEqual([
      [Math.round(tl(4_000) / 1.2)],
    ]);
    expect(linesOf(w, w.firm)).toEqual([
      ["2026-12-22", tl(10_000)],
      ["2027-01-03", tl(4_000)],
    ]);
    agree(w.trip, [w.firm]);
    // The debt keeps its age.
    expect(
      w.call<{ debts?: unknown }>("party.account.state", {
        customer: w.firm.id,
      })
    ).toMatchObject({ balance: tl(14_000) });
  });

  it("extended for the same price writes no money, on any day", () => {
    const w = rented();
    w.go("2027-01-03T12:00");
    w.call("rental.extend", {
      contract: w.id,
      endsAt: "2027-01-06T12:00",
      total: tl(10_000),
      manualReason: "Bizden",
    });
    expect(on(w, "rental-income", "2027-01-03", "amount")).toEqual([]);
    expect(linesOf(w, w.firm)).toEqual([["2026-12-22", tl(10_000)]]);
  });

  it("cut for an early return: the cut is of its own day", () => {
    const w = rented();
    w.go("2026-12-28T12:00");
    w.back(w.id);
    const was = booksOf(w, "2026-12-28", [w.firm]);
    w.go("2027-01-03T12:00");
    w.call("rental.return.close", {
      contract: w.id,
      rentCut: { amount: tl(4_000), reason: "Erken iade" },
    });
    expect(booksOf(w, "2026-12-28", [w.firm])).toEqual(was);
    expect(on(w, "rental-income", "2027-01-03", "item", "amount")).toEqual([
      ["Kira", -tl(4_000)],
    ]);
    expect(linesOf(w, w.firm).at(-1)).toEqual(["2027-01-03", -tl(4_000)]);
    agree(w.trip, [w.firm]);
  });

  it("of months, back early: the month stands until the day it came back", () => {
    const w = rented({
      kind: "long_term",
      endsAt: "2027-12-22T12:00",
      total: tl(30_000),
    });
    const was = booksOf(w, "2027-01-05", [w.firm]);
    expect(was.owed).toEqual([tl(30_000)]);
    w.go("2027-01-06T12:00");
    w.back(w.id);
    const [month] = w.detail(w.id).months;
    const left = month?.amount as number;
    expect(left).toBeLessThan(tl(30_000));
    expect(booksOf(w, "2027-01-05", [w.firm])).toEqual(was);
    expect(on(w, "rental-income", "2027-01-06", "item", "amount")).toEqual([
      ["Kira", left - tl(30_000)],
    ]);
    expect(linesOf(w, w.firm)).toEqual([
      ["2026-12-22", tl(30_000)],
      ["2027-01-06", -tl(30_000)],
      ["2027-01-06", left],
    ]);
    agree(w.trip, [w.firm]);
  });

  it("with a charge given up later: it was asked for until then", () => {
    const w = rented();
    const toll = w.add("charges.chargeback", {
      charge_kind: "toll",
      vehicle: w.clio.id,
      occurred_at: "2026-12-22T13:00",
      amount: tl(120),
    });
    w.go("2026-12-23T12:00");
    w.call("charges.charge", { charges: [toll.id], fee: tl(12) });
    const was = booksOf(w, "2027-01-02", [w.firm]);
    w.go("2027-01-03T12:00");
    w.call("charges.waive", { charges: [toll.id], reason: "Bizden" });
    expect(booksOf(w, "2027-01-02", [w.firm])).toEqual(was);
    expect(on(w, "rental-income", "2027-01-03", "item", "amount")).toEqual([
      ["Yansıtma", -tl(12)],
    ]);
    expect(on(w, "vehicle-profit", "2027-01-03", "income")).toEqual([
      [-tl(10)],
    ]);
    expect(linesOf(w, w.firm).at(-1)).toEqual(["2027-01-03", -tl(132)]);
    agree(w.trip, [w.firm]);
  });
});

describe("money", () => {
  it("taken back later: in on its day, out on the other", () => {
    const w = rented();
    w.call("billing.collect", {
      customer: w.firm.id,
      amount: tl(2_000),
      method: "wire_transfer",
    });
    const was = booksOf(w, "2027-01-02", [w.firm]);
    expect(was.owed).toEqual([tl(8_000)]);
    w.go("2027-01-03T12:00");
    const [{ id: movement }] = w
      .engine()
      .data.db.prepare("SELECT id FROM treasury_movement")
      .all() as [{ id: string }];
    w.call("billing.collect.reverse", { movement, reason: "Yanlış" });
    expect(booksOf(w, "2027-01-02", [w.firm])).toEqual(was);
    expect(reportOf(w, "cash-day", "2027-01-03", "2027-01-03")).toHaveLength(1);
    expect(linesOf(w, w.firm)).toEqual([
      ["2026-12-22", tl(10_000)],
      ["2026-12-22", -tl(2_000)],
      ["2027-01-03", tl(2_000)],
    ]);
    agree(w.trip, [w.firm]);
  });
});

describe("an expense", () => {
  const spent = () => {
    const w = rented();
    const usta = w.customer("Usta Servis", { kind: "company" });
    const expense = w.add("vehicles.expense", {
      vehicle: w.clio.id,
      expense_kind: "repair",
      spent_on: "2026-12-22",
      amount: tl(5_000),
      vat_amount: tl(1_000),
      supplier: usta.id,
    });
    const reverse = (): void => {
      w.call("vehicles.expense.reverse", { expense: expense.id });
    };
    return { ...w, usta, reverse };
  };

  it("taken back later goes off on that day, on the supplier's account too", () => {
    const w = spent();
    const was = booksOf(w, "2027-01-02", [w.usta]);
    expect(was.owed).toEqual([-tl(6_000)]);
    w.go("2027-01-03T12:00");
    w.reverse();
    expect(booksOf(w, "2027-01-02", [w.usta])).toEqual(was);
    expect(on(w, "vehicle-profit", "2027-01-03", "expense")).toEqual([
      [-tl(5_000)],
    ]);
    expect(on(w, "vehicle-expenses", "2027-01-03", "amount", "vat")).toEqual([
      [-tl(5_000), -tl(1_000)],
    ]);
    expect(linesOf(w, w.usta)).toEqual([
      ["2026-12-22", -tl(6_000)],
      ["2027-01-03", tl(6_000)],
    ]);
    agree(w.trip, [w.usta]);
  });

  it("taken back on its own day leaves no trace", () => {
    const w = spent();
    w.reverse();
    expect(on(w, "vehicle-expenses", "2026-12-22", "amount")).toEqual([]);
    expect(linesOf(w, w.usta)).toEqual([]);
  });
});

describe("a vehicle bought and sold", () => {
  const sold = () => {
    const g = openGallery();
    const [partner, buyer, seller] = [
      g.customer("Ortak Kişi"),
      g.customer("Alan Kişi", { id_no: "10000000146" }),
      g.customer("Satan Kişi"),
    ];
    const egea = g.bought({
      ownership: "partnership",
      shares: [{ partner: partner.id, share: 4_000, invested: tl(320_000) }],
      seller: seller.id,
      min_price: null,
    });
    g.file(egea);
    return { ...g, partner, buyer, seller, egea };
  };

  it("with its delivery taken back: sold on its day, off on the other", () => {
    const g = sold();
    const deal = g.open(g.egea, g.buyer, 850_000, {
      tradein: g.appraise(g.buyer, { purpose: "tradein" }).id,
      tradein_value: tl(300_000),
    });
    g.deliver(deal);
    const who = [g.buyer, g.partner, g.seller];
    const day = g.today().day;
    const was = booksOf(g, day, who);
    expect(was.reports[3]).toMatchObject([
      { price: tl(850_000), partners: tl(20_000), ours: tl(30_000) },
    ]);
    g.days(3);
    const later = g.today().day;
    g.call("deals.deliver.reverse", { deal: deal.id, reason: "Yanlış" });
    expect(booksOf(g, day, who)).toEqual(was);
    expect(on(g, "sales", later, "price", "partners", "ours")).toEqual([
      [-tl(850_000), -tl(20_000), -tl(30_000)],
    ]);
    expect(on(g, "vehicle-profit", later, "income", "expense", "net")).toEqual([
      [-tl(850_000), -tl(800_000), -tl(50_000)],
    ]);
    agree(g.trip, who);
    expect(g.balance(g.partner)).toBe(0);
  });

  it("with its price corrected, its seller taken off and written again", () => {
    const g = sold();
    const day = g.today().day;
    const change = (values: Values): void => {
      g.change("stock.vehicle", g.get("stock.vehicle", g.egea.id), values);
    };
    const was = booksOf(g, day, [g.seller]);
    expect(was.owed).toEqual([-tl(800_000)]);
    g.days(2);
    change({ purchase_price: tl(780_000) });
    expect(booksOf(g, day, [g.seller])).toEqual(was);
    agree(g.trip, [g.seller]);
    const corrected = g.today().day;
    const second = booksOf(g, corrected, [g.seller]);
    g.days(2);
    change({ seller: null });
    expect(g.balance(g.seller)).toBe(0);
    g.days(2);
    change({ seller: g.seller.id });
    expect(booksOf(g, corrected, [g.seller])).toEqual(second);
    expect(g.balance(g.seller)).toBe(-tl(780_000));
    agree(g.trip, [g.seller]);
  });
});

/** How SQLite reads what the report asks: the plan of each statement, the page's first. */
const plansOf = (
  world: ReturnType<typeof rented>,
  id: string,
  about: string
): readonly string[] => {
  const spy = vi.spyOn(DatabaseSync.prototype, "prepare");
  reportOf(world, id, "2026-12-01", "2026-12-31");
  const asked = spy.mock.calls.map(([sql]) => sql);
  spy.mockRestore();
  return asked
    .filter((sql) => sql.includes(about) && sql.includes(" AS r"))
    .map((sql) =>
      (
        world.engine().data.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as {
          detail: string;
        }[]
      )
        .map(({ detail }) => detail)
        .join("\n")
    );
};

// Guard: the arm of the changed debts kept SQLite from the days asked for; a month's income read
// every year's rentals. Then a year's page wrote out all of its rows to show the newest 200.
it("reads a period's income by its days, the newest first", () => {
  const plans = plansOf(rented(), "rental-income", "rent_json");
  expect(plans.length).toBe(2);
  for (const plan of plans) {
    expect(plan).toMatch(
      /SEARCH m USING (?:COVERING )?INDEX party_movement_day_idx \(date>/u
    );
    expect(plan).toMatch(
      /SEARCH h USING (?:COVERING )?INDEX trip_chargeback_charged_idx \(charged_on>/u
    );
    expect(plan).not.toMatch(/^SCAN [mh]\b/mu);
  }
  expect(plans[0]).toContain("MERGE (UNION ALL)");
  expect(plans[0]).not.toContain("SCAN r");
});

// Guard: the days were asked of an expression; a month's charges read every charge ever, twice.
it("reads a period's charges by its days, the newest first", () => {
  const plans = plansOf(rented(), "charges", "trip_chargeback");
  expect(plans.length).toBe(2);
  for (const plan of plans)
    expect(plan).toMatch(
      /SEARCH h USING (?:COVERING )?INDEX trip_chargeback_day_idx \(occurred_at>/u
    );
  expect(plans[0]).not.toContain("USE TEMP B-TREE FOR ORDER BY");
});
