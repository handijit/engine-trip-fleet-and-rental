// A figure of the bottom bar is the number, or the sum, of the very list it opens.
import { expect, it } from "vitest";

import {
  barFiguresOf,
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { BarFigure } from "@handijitcom/engine-trip-fleet-and-rental";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";
import type { Trip } from "../support/trip";

/** The figures the page draws, each with what the data process counts for it. */
const barOf = ({
  call,
}: Pick<Trip, "call">): Record<
  string,
  BarFigure & { readonly value: number | undefined }
> => {
  const values = call<Record<string, number>>("dashboard.bar");
  return Object.fromEntries(
    barFiguresOf(PROGRAM.isModuleOn).map((figure) => [
      figure.id,
      { ...figure, value: values[figure.id] },
    ])
  );
};
const valuesOf = ({ call }: Pick<Trip, "call">): Record<string, number> =>
  call("dashboard.bar");
const owedIn = ({ call }: Pick<Trip, "call">): number =>
  call<{ rows: { balance: number }[] }>("party.account.debtors", {
    limit: 500,
  }).rows.reduce((sum, { balance }) => sum + balance, 0);

it("counts the vehicles and rentals of its lists, and the money of the accounts", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  rental.vehicle(rental.economy, { km: 10_000 });
  const before = valuesOf(rental);
  expect(before).toMatchObject({ rented: 0, available: 2, returning: 0 });

  const ali = rental.driver("Ali Demir").id;
  const { id } = rental.save({
    customer: ali,
    isConsumer: false,
    drivers: [{ customer: ali }],
  });
  rental.sign(rental.out(id));
  rental.call("billing.collect", {
    source: rental.contractRef(id),
    amount: tl(1_000),
    method: "cash",
  });
  rental.call("billing.collect", {
    source: rental.contractRef(id),
    amount: tl(500),
    method: "wire_transfer",
  });
  const after = valuesOf(rental);
  expect(after).toMatchObject({
    rented: 1,
    available: 1,
    returning: 0,
    receivable: owedIn(rental),
    cash: (before["cash"] as number) + tl(1_000),
    bank: (before["bank"] as number) + tl(500),
  });
  expect(after["receivable"]).toBe(tl(2_500));
  // The day turns: the same rental comes back today.
  rental.go("2026-12-26T08:00");
  expect(valuesOf(rental)).toMatchObject({ rented: 1, returning: 1 });
  // Its hour has passed: it is late, on Bugün and in the bar alike.
  rental.go("2026-12-26T23:00");
  expect(valuesOf(rental)).toMatchObject({ rented: 1, returning: 0 });
});

it("says one number of one thing, on Bugün and in the bar", () => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  const { figures } = trip.today();
  expect(figures["inStock"]).toBeGreaterThan(0);
  expect(valuesOf(trip)).toMatchObject({
    inStock: figures["inStock"],
    returning: figures["returningToday"],
  });
});

it("counts a gallery's stock, and leaves out what its program has no list for", () => {
  const g = openGallery();
  g.bought();
  g.bought();
  const bar = barOf(g);
  expect(bar["inStock"]).toMatchObject({
    value: 2,
    kind: "count",
    route: { view: "stock", tab: "standing" },
  });
  expect(bar["receivable"]?.value).toBe(owedIn(g));
});

it("values the stock by our own money, as the stock report does", () => {
  const g = openGallery();
  g.spend(g.bought(), 10_000);
  const owner = g.customer("Araç Sahibi", { kind: "owner" });
  const left = g.stock({
    ownership: "consignment",
    purchase_price: null,
    consignor: owner.id,
    consignor_price: tl(700_000),
  });
  g.spend(left, 5_000);
  const { totals } = g.call<{ totals: { capital: { value: number } } }>(
    "dashboard.report.page",
    { id: "stock", request: { filters: { status: "Satışta" } } }
  );
  expect(barOf(g)["stockValue"]).toMatchObject({
    label: "Stok değeri",
    value: tl(815_000),
    route: { view: "report", id: "stock" },
  });
  expect(totals.capital.value).toBe(tl(815_000));
});

it("lists whom we owe, the most first, and the bar has their sum", () => {
  const g = openGallery();
  const [ali, veli] = [g.customer("Ali Demir"), g.customer("Veli Kaya")];
  g.bought({ seller: ali.id, purchase_price: tl(50_000) });
  g.bought({ seller: veli.id, purchase_price: tl(300_000) });
  g.customer("Borçlu Kişi", { opening_balance: tl(900) });
  const { rows } = g.list("party.account", {
    filters: { creditor: true },
    sort: { field: "balance", direction: "asc" },
  });
  expect(rows.map((row) => [row["name"], row["balance"]])).toEqual([
    ["Veli Kaya", -tl(300_000)],
    ["Ali Demir", -tl(50_000)],
  ]);
  expect(barOf(g)["payable"]).toMatchObject({
    label: "Borç",
    value: tl(350_000),
    route: { view: "customers", tab: "creditors" },
  });
  // A rental's bar has no such figure: its design does not ask for it.
  const program = defineTripProgram({
    id: "kiralama",
    name: "Kiralama",
    glyph: "program-frame",
    modules: MODULE_LIST.filter(
      (module) => !["stock", "wanted", "deals"].includes(module)
    ),
  });
  const ids = [
    "rented",
    "available",
    "returning",
    "receivable",
    "cash",
    "bank",
  ];
  expect(Object.keys(valuesOf(openTrip({ program })))).toEqual(ids);
  expect(barFiguresOf(program.isModuleOn).map(({ id }) => id)).toEqual(ids);
});
