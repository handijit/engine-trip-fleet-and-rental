// A customer's name changed on the card: everything that still lives says the new one, a name written
// otherwise by hand stays, and what ended or was issued says what it said.
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { TRIP_OPERATIONS } from "../../lib/shared/channels";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";
import type { Row } from "../support/trip";

const OLD = "Ece Karaca";
const NEW = "Ece Karaca Doğan";
const BY_HAND = "Şoför Hasan";

const given = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const customer = rental.driver(OLD);
  for (let index = 0; index < 6; index += 1) rental.vehicle(rental.economy);
  let month = 0;
  const book = (name: string, phone: unknown = "0532 111 22 33"): Row => {
    month += 1;
    return rental.add("rental.reservation", {
      customer: customer.id,
      vehicle_class: rental.economy.id,
      contact_name: name,
      phone,
      pickup_at: `2027-0${String(month)}-10T12:00`,
      return_at: `2027-0${String(month)}-12T12:00`,
    });
  };
  const nameOf = (row: Row): unknown =>
    rental.get("rental.reservation", row.id)["contact_name"];
  const rename = (name: string, more = {}): void => {
    rental.change("party.account", customer, { name, ...more });
  };
  const rented = () => {
    const { id } = rental.save({
      customer: customer.id,
      isConsumer: false,
      drivers: [{ customer: customer.id }],
    });
    rental.sign(rental.out(id));
    return rental.contractRef(id);
  };
  const buyer = (invoice: string) =>
    rental.call<{ document: { party: { name: string; address: string } } }>(
      "billing.invoice.detail",
      { invoice }
    ).document.party;
  return { rental, customer, book, nameOf, rename, rented, buyer };
};

describe("a customer renamed on the card", () => {
  it("is renamed in the reservations that wait, not in those that ended or say another", () => {
    const { rental, book, nameOf, rename } = given();
    const [open, byHand, ended] = [book(OLD), book(BY_HAND), book(OLD)];
    rental.call("rental.reservation.cancel", {
      reservation: ended.id,
      reason: "Vazgeçti",
    });
    rename(NEW);
    expect([open, byHand, ended].map(nameOf)).toEqual([NEW, BY_HAND, OLD]);
    const found = (search: string) =>
      rental
        .list("rental.reservation", { search })
        .rows.map(({ id }) => id)
        .toSorted();
    expect(found("Doğan")).toEqual([open.id]);
  });

  it("is called at the new number, unless another was written or the reservation ended", () => {
    const { rental, customer, book, nameOf, rename } = given();
    const old = customer["phone"];
    const [open, byHand, other, ended] = [
      book(OLD, old),
      book(BY_HAND, old),
      book(OLD, "0532 999 88 77"),
      book(OLD, old),
    ];
    rental.call("rental.reservation.cancel", {
      reservation: ended.id,
      reason: "Vazgeçti",
    });
    rename(OLD, { phone: "0533 444 55 66" });
    const phoneOf = ({ id }: Row): unknown =>
      rental.get("rental.reservation", id)["phone"];
    expect([open, byHand, other, ended].map(phoneOf)).toEqual([
      "+905334445566",
      "+905334445566",
      "+905329998877",
      old,
    ]);
    expect(nameOf(byHand)).toBe(BY_HAND);
    expect(
      rental
        .list("rental.reservation", { search: "0533 444 55 66" })
        .rows.map(({ id }) => id)
        .toSorted()
    ).toEqual([open.id, byHand.id].toSorted());
  });

  it("is the buyer of a draft until it is issued, with the address", () => {
    const { rental, rename, rented, buyer } = given();
    const { id: invoice } = rental.call<{ id: string }>(
      "billing.invoice.draft",
      { source: rented() }
    );
    rename(NEW, { address: "Gül Sokak 7" });
    expect(buyer(invoice)).toMatchObject({
      name: NEW,
      address: "Gül Sokak 7",
    });
    const { version } = rental.get("billing.invoice", invoice);
    rental.call("billing.invoice.issue", { invoice, version });
    rename("Ece Yılmaz");
    expect(buyer(invoice)).toMatchObject({ name: NEW });
    // The return of an issued one is a draft of today.
    const { id: back } = rental.call<{ id: string }>("billing.invoice.return", {
      invoice,
    });
    expect(buyer(back)).toMatchObject({ name: "Ece Yılmaz" });
  });

  it("leaves a draft and a reservation unwritten when the card's change is none of theirs", () => {
    const { rental, customer, book, rented } = given();
    const open = book(OLD);
    const { id: invoice } = rental.call<{ id: string }>(
      "billing.invoice.draft",
      { source: rented() }
    );
    const versions = () => [
      rental.get("billing.invoice", invoice).version,
      rental.get("rental.reservation", open.id).version,
    ];
    const before = versions();
    rental.change("party.account", rental.get("party.account", customer.id), {
      birth_date: "1991-06-02",
    });
    expect(versions()).toEqual(before);
  });

  it("is the name on the money taken from then on", () => {
    const { rental, rename, rented } = given();
    const source = rented();
    const collect = () =>
      rental.call<{ id: string; output: string }>("billing.collect", {
        source,
        amount: tl(100),
        method: "card",
      });
    const before = collect();
    rename(NEW);
    const after = collect();
    const payer = ({ id }: { id: string }) =>
      rental.get("billing.payment", id)["party_name"];
    expect([before, after].map(payer)).toEqual([OLD, NEW]);
    expect(rental.text(rental.print(after.output, after.id).html)).toContain(
      NEW
    );
  });

  it("is the old one again everywhere when the change is undone", () => {
    const { rental, book, nameOf, rename, rented, buyer } = given();
    const open = book(OLD);
    const { id: invoice } = rental.call<{ id: string }>(
      "billing.invoice.draft",
      { source: rented() }
    );
    rename(NEW);
    rental.engine().undo.undo();
    expect([nameOf(open), buyer(invoice).name]).toEqual([OLD, OLD]);
  });
});

/** What is asked of each reading channel; the ones left out answer no name of a customer. */
const NAMELESS = [
  "billing.discounted",
  "core.document.choices",
  "party.charge.get",
  "treasury.session.list",
  "vehicles.meter.history",
  "vehicles.damage.read",
  "vehicles.docs.due",
  "upkeep.plan.list",
  "upkeep.due",
  "rental.availability.check",
  "rental.availability.ask",
  "rental.eligibility.check",
  "rental.reservation.ending",
  "rental.contract.preview",
  "rental.return.compare",
  "rental.extend.preview",
  "rental.notice.text",
  "charges.import.preview",
  "rates.tariff.read",
  "rates.tariff.raisePreview",
  "rates.quote",
  "stock.summary",
  "stock.listing.text",
  "stock.feed.export",
  "dashboard.report.list",
];

/** What was issued, and the money taken before: they say what they said. */
const WRITTEN = [
  "billing.payment.detail",
  "billing.invoice.eInvoice",
  "billing.invoice.eArchive.portal",
];

it("leaves no old name in any channel of a sample whose every customer is renamed", () => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  const every = (channel: string, filters = {}): Row[] =>
    trip.list(channel, { filters, limit: 500 }).rows;
  const olds: string[] = [];
  for (const [index, row] of every("party.account").entries()) {
    const said = trip.answer<{ ok?: boolean }>("party.account:save", {
      id: row.id,
      version: row.version,
      name: `Zeynep ${String(index)} Yenisoy`,
    });
    if (said.ok !== false) olds.push(row["name"] as string);
  }
  expect(olds.length).toBeGreaterThan(30);
  const asked = new Set<string>();
  const stale: string[] = [];
  const look = (channel: string, input?: unknown): void => {
    asked.add(channel);
    const said = trip.call(channel, input);
    // Who asked about a vehicle and has no card is known by the name written there alone.
    const text = JSON.stringify(
      channel === "stock.interest.list"
        ? (said as unknown as Row[]).filter((row) => row["customer"] !== null)
        : said
    );
    for (const old of olds)
      if (text.includes(old)) stale.push(`${channel}: ${old}`);
  };
  const each = (channel: string, field: string, rows: readonly Row[]): void => {
    expect(rows.length, channel).toBeGreaterThan(0);
    for (const { id } of rows) look(channel, { [field]: id });
  };
  const customers = every("party.account");
  // What ended or was issued, and the money taken before, say what they said.
  const reservations = every("rental.reservation", { open: true });
  const drafts = every("billing.invoice", { status: ["draft"] });
  for (const channel of [
    "party.account",
    "rental.contract",
    "deals.deal",
    "charges.chargeback",
    "billing.deposit",
    "stock.appraisal",
    "wanted.wanted",
    "stock.vehicle",
    "vehicles.expense",
  ]) {
    look(`${channel}:list`, { limit: 500 });
    for (const { id } of every(channel)) look(`${channel}:get`, id);
  }
  look("rental.reservation:list", { filters: { open: true }, limit: 500 });
  look("billing.invoice:list", { filters: { status: ["draft"] }, limit: 500 });
  each("billing.invoice.detail", "invoice", drafts);
  each("billing.invoice.eInvoice.check", "invoice", drafts);
  each("party.account.state", "customer", customers);
  each("party.account.statement", "customer", customers);
  each("party.duplicates.merged", "customer", customers);
  look("party.account.debtors", { limit: 500 });
  look("party.duplicates.find", { name: "Zeynep 1 Yenisoy" });
  each("rental.contract.detail", "contract", every("rental.contract"));
  each("billing.deposit.detail", "deposit", every("billing.deposit"));
  each("deals.detail", "deal", every("deals.deal"));
  each("deals.distribution.preview", "deal", every("deals.deal"));
  each("stock.interest.list", "vehicle", every("stock.vehicle"));
  each("vehicles.profit", "vehicle", every("vehicles.vehicle"));
  each("wanted.matches", "wanted", every("wanted.wanted", { state: ["open"] }));
  for (const row of every("stock.appraisal"))
    if (row["plate"] !== null)
      look("stock.appraisal.history", { plate: row["plate"] });
  look("rental.availability.grid", { from: "2026-12-20", days: 31 });
  look("dashboard.today");
  for (const old of olds) {
    look("shell.search", { text: old });
    // Found by the new name alone, in the lists a record is chosen from too.
    for (const [channel, filters] of [
      ["party.account", {}],
      ["rental.contract", {}],
      ["rental.reservation", { open: true }],
      ["billing.invoice", { status: ["draft"] }],
      ["deals.deal", {}],
      ["billing.deposit", {}],
      ["wanted.wanted", {}],
    ] as const)
      expect(
        trip.list(channel, { search: old, filters }).total,
        `${channel} ${old}`
      ).toBe(0);
  }
  const reports = trip
    .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
    .flatMap((group) => group.reports);
  for (const { id } of reports) {
    look("dashboard.report.get", { id });
    look("dashboard.report.page", { id, request: { filters: {} } });
  }
  expect(reservations.length).toBeGreaterThan(0);
  expect(stale).toEqual([]);

  look("dashboard.bar");
  const unasked = Object.entries(TRIP_OPERATIONS)
    .filter(([, access]) => access === "read")
    .map(([channel]) => channel)
    .filter(
      (channel) =>
        !asked.has(channel) && ![...NAMELESS, ...WRITTEN].includes(channel)
    );
  expect(unasked).toEqual([]);
}, 60_000);
