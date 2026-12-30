// What a customer reads: a paper speaks of its own work alone. The customer's older debt is on the
// account's statement, what a vehicle cost is on the profit statement, and nowhere else.
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Trip } from "../support/trip";

/** An older debt no other amount of these worlds looks like. */
const OLDER = 7_777;
const OLDER_TEXT = /7\.777/u;

/** Every paper of these records, as its text; none is refused. */
const textsOf = (
  trip: Pick<Trip, "print" | "text">,
  papers: Readonly<Record<string, readonly string[]>>
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(papers).flatMap(([output, records]) =>
      records.map((record, index) => [
        `${output} ${String(index + 1)}`,
        trip.text(trip.print(output, record).html),
      ])
    )
  );
const saying = (texts: Record<string, string>, what: RegExp): string[] =>
  Object.keys(texts).filter((name) => what.test(texts[name] as string));
const receiptsOf = (trip: Pick<Trip, "list">): string[] =>
  trip.list("billing.payment").rows.map(({ id }) => id);

describe("a paper of a customer with an older debt", () => {
  it("never says it for a rental; the account's statement does", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
      tax_office: "Kadıköy",
      address: "Sanayi Cad. 2",
      opening_balance: tl(OLDER),
    });
    const reservation = rental.add("rental.reservation", {
      customer: firm.id,
      contact_name: "Demir Ltd.",
      phone: "0532 155 00 09",
      vehicle_class: rental.economy.id,
      pickup_at: "2027-02-01T10:00",
      return_at: "2027-02-03T10:00",
      channel: "phone",
    });
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
    });
    const collect = (lira: number): unknown =>
      rental.call("billing.collect", {
        source: rental.contractRef(id),
        amount: tl(lira),
        method: "cash",
      });
    collect(1_000);
    const out = rental.out(id);
    rental.sign(out);
    collect(500);
    const back = rental.back(id);
    const { id: invoice } = rental.call<{ id: string }>(
      "billing.invoice.draft",
      { source: rental.contractRef(id) }
    );
    const texts = textsOf(rental, {
      "rental-contract": [id],
      "handover-slip": [out, back],
      "reservation-confirm": [reservation.id],
      "pre-information": [id],
      payment: receiptsOf(rental),
      invoice: [invoice],
    });
    expect(Object.keys(texts).length).toBeGreaterThan(7);
    expect(saying(texts, OLDER_TEXT)).toEqual([]);
    expect(
      rental.text(rental.print("account-statement", firm.id).html)
    ).toMatch(OLDER_TEXT);
    // Nothing was paid ahead: the form does not say "0,00 TL".
    expect(texts["reservation-confirm 1"]).not.toContain("Ön ödeme:");
    // The invoice says its total once.
    expect(texts["invoice 1"]).not.toMatch(/ Toplam 4\.000,00 TL/u);
    expect(texts["invoice 1"]).toMatch(/Kalan 2\.500,00 TL/u);
  });

  it("never says it for a sale, nor what the vehicle cost", () => {
    const g = openGallery();
    const seller = g.customer("Satan Kişi");
    const buyer = g.customer("Ece Kaya", {
      id_no: "10000000146",
      address: "Lale Sokak 5",
      opening_balance: tl(OLDER),
    });
    const stock = g.bought({
      purchase_price: tl(612_345),
      seller: seller.id,
      list_price: tl(950_000),
    });
    g.file(stock);
    g.spend(stock, 13_579);
    const deal = g.open(stock, buyer, 900_000);
    const collect = (lira: number): unknown =>
      g.call("billing.collect", {
        source: g.dealRef(deal),
        amount: tl(lira),
        method: "wire_transfer",
      });
    collect(50_000);
    const { invoice } = g.deliver(deal);
    collect(100_000);
    const texts = textsOf(g, {
      "sale-protocol": [deal.id],
      "delivery-slip": [deal.id],
      "price-card": [stock.id],
      payment: receiptsOf(g),
      ...(invoice === null ? {} : { invoice: [invoice] }),
    });
    expect(Object.keys(texts).length).toBeGreaterThan(4);
    expect(saying(texts, OLDER_TEXT)).toEqual([]);
    // Open question G15 (SORULAR-28.md): the VAT row of a special base (KDV Kanunu md. 23/f) names
    // what is outside it, which is the purchase price. Only that row is set apart; the rest of the
    // invoice and every other paper are held to the rule.
    const G15 =
      /KDV \(özel matrah [\d.,]+, KDV(?:'|&#39;)ye girmeyen 612\.345,00, kod 812\)/u;
    expect(saying(texts, G15)).toEqual(["invoice 1"]);
    texts["invoice 1"] = (texts["invoice 1"] as string).replace(G15, "");
    // Bought for, spent on it, both together, and what was left of the price.
    expect(
      saying(texts, /612\.345|13\.579|625\.924|274\.076|287\.655|Maliyet|Kâr/u)
    ).toEqual([]);
    expect(g.text(g.print("profit-statement", deal.id).html)).toContain(
      "612.345"
    );
  });
});

describe("a long rental's contract", () => {
  it("says that its total is of the months so far", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
    });
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      kind: "long_term",
      endsAt: "2027-06-22T12:00",
      total: tl(20_000),
      manualReason: "Anlaşma",
      drivers: [{ customer: rental.driver("Ali Demir").id }],
    });
    rental.sign(rental.out(id));
    const text = rental.text(rental.print("rental-contract", id).html);
    expect(text).toContain("Bugüne kadarki toplam 20.000,00 TL");
  });
});

/**
 * A paper handed out by an earlier version, which wrote the customer's other debts under it, stays
 * the paper the customer holds; the same paper given for the first time today has none of it.
 */
it("prints a kept paper of an earlier version as it was given, older debt and all", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
    opening_balance: tl(OLDER),
  });
  const rent = (from: string, to: string): string =>
    rental.save({
      customer: firm.id,
      isConsumer: false,
      startsAt: from,
      endsAt: to,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
    }).id;
  const kept = rent("2026-12-22T12:00", "2026-12-24T12:00");
  rental.sign(rental.out(kept));
  const say = (id: string): string =>
    rental.text(rental.print("rental-contract", id).html);
  expect(say(kept)).not.toMatch(OLDER_TEXT);

  // As version 1.0.8 kept it: its own revision of the template, its own data.
  const { db } = rental.engine().data;
  const { print, data, revisions } = db
    .prepare(
      `SELECT id AS print, data, revisions FROM doctemplate_print
       WHERE output = 'rental-contract' AND record_id = ?`
    )
    .get(kept) as { print: string; data: string; revisions: string };
  const [layout, now] = Object.entries(
    JSON.parse(revisions) as Record<string, string>
  )[0] as [string, string];
  const earlier = randomUUID();
  // The kept paper's revision is the older one: the program's own of today comes after it.
  db.prepare(
    `UPDATE doctemplate_revision
     SET revision_no = revision_no + 1, revision_key = revision_key || '-today' WHERE id = ?`
  ).run(now);
  db.prepare(
    `INSERT INTO doctemplate_revision (id, created_at, updated_at, template_id, revision_no,
       revision_key, source, css, layout, required, field_values)
     SELECT ?, created_at, updated_at, template_id, revision_no - 1, revision_key || '-earlier',
       replace(source, '<div class="hd-section">GENEL KOŞULLAR</div>',
         '<p>Önceki borcunuz {{account.previous | money}}</p><div class="hd-section">GENEL KOŞULLAR</div>'),
       css, layout, required, field_values FROM doctemplate_revision WHERE id = ?`
  ).run(earlier, now);
  db.prepare(
    "UPDATE doctemplate_print SET data = ?, revisions = ? WHERE id = ?"
  ).run(
    JSON.stringify({ ...JSON.parse(data), account: { previous: tl(OLDER) } }),
    JSON.stringify({ [layout]: earlier }),
    print
  );

  expect(say(kept)).toMatch(/Önceki borcunuz 7\.777,00 TL/u);
  expect(say(rent("2027-01-22T12:00", "2027-01-24T12:00"))).not.toMatch(
    /Önceki borcunuz|7\.777/u
  );
});
