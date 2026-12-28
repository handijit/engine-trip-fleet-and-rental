// A paper is kept in the step that issues it, whole or not at all; one only looked at is not kept,
// and one handed out later stays as it was given (`outputs.keep`).
import { describe, expect, it } from "vitest";

import { expectWhole } from "../support/cut";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Trip } from "../support/trip";

const PRINTS = "doctemplate_print";

/** A company's vehicle out on hire. */
const hired = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [900, 900, 900, 900, 900]]]);
  const firm = rental.customer("Demir Ltd.", { kind: "company" });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Can Demir").id }],
  });
  return { rental, id, source: rental.contractRef(id), slip: rental.out(id) };
};
/** The papers kept, by their output. */
const keptOf = ({ engine }: Trip): string[] =>
  (
    engine()
      .db.raw.prepare(`SELECT output FROM ${PRINTS} ORDER BY output`)
      .all() as { output: string }[]
  ).map(({ output }) => output);
const rename = (trip: Trip, name: string): void => {
  const { version } = trip.call<{ version: number }>("core.company.get");
  trip.call("core.company.save", { version, name, legal_name: name });
};

describe("a step cut off at its paper leaves nothing behind", () => {
  it("signing a handover: its slip and its contract", () => {
    const { rental, slip } = hired();
    const wrote = expectWhole(rental, PRINTS, () => {
      rental.sign(slip);
    });
    expect(wrote).toEqual(expect.arrayContaining(["trip_handover", PRINTS]));
    expect(keptOf(rental)).toEqual(["handover-slip", "rental-contract"]);
  });

  it("taking money and closing its till", () => {
    const { rental, slip, source } = hired();
    rental.sign(slip);
    const wrote = expectWhole(rental, PRINTS, () =>
      rental.call("billing.collect", {
        source,
        amount: tl(500),
        method: "cash",
      })
    );
    expect(wrote).toContain("treasury_movement");
    const [till] = rental.call<{
      tills: { summary: { session: { id: string } } }[];
    }>("treasury.session.read").tills;
    const closed = expectWhole(rental, PRINTS, () =>
      rental.call("treasury.session.close", {
        counts: [{ sessionId: till?.summary.session.id, counted: tl(500) }],
      })
    );
    expect(closed).toContain("treasury_session");
    expect(keptOf(rental)).toContain("cash-close");
  });

  it("issuing an invoice", () => {
    const { rental, slip, source } = hired();
    rental.sign(slip);
    const { id: invoice, version } = rental.call<{
      id: string;
      version: number;
    }>("billing.invoice.draft", { source });
    const wrote = expectWhole(rental, PRINTS, () =>
      rental.call("billing.invoice.issue", { invoice, version })
    );
    expect(wrote).toContain("commercialdocument_document");
  });
});

describe("a paper of a record that is over", () => {
  it("follows it while it is looked at and stays as it was once handed out", () => {
    const g = openGallery();
    const seller = g.customer("Ali Satıcı");
    const { id } = g.appraise(seller);
    const buyer = g.customer("Veli Alıcı");
    const owned = g.bought();
    const consigned = g.bought({
      ownership: "consignment",
      purchase_price: null,
      purchase_document: null,
      consignor: seller.id,
      consignor_price: tl(700_000),
    });
    const deal = g.open(owned, buyer, 900_000);
    g.file(owned);
    g.deliver(deal);
    g.call("stock.appraisal.reject", { appraisal: id });
    g.call("stock.returnToOwner", { vehicle: consigned.id, day: DAY });
    const papers = [
      { output: "appraisal-form", record: id },
      { output: "consignment-slip", record: consigned.id },
      { output: "delivery-slip", record: deal.id },
      { output: "profit-statement", record: deal.id },
      { output: "sale-protocol", record: deal.id },
    ];
    const show = () =>
      papers.map(({ output, record }) =>
        g.print(output, record).html.includes("Yeni Oto")
      );
    expect(show()).not.toContain(true);
    g.call("outputs.merge", { items: papers.slice(0, 1) });
    expect(keptOf(g)).toEqual([]);
    rename(g, "Yeni Oto");
    expect(show()).not.toContain(false);

    for (const paper of papers) g.call("outputs.keep", { items: [paper] });
    expect(keptOf(g)).toEqual(papers.map(({ output }) => output));
    rename(g, "Son Oto");
    expect(show()).not.toContain(false);
  });

  it("is a new one when the record was opened again", () => {
    const g = openGallery();
    const offer = g.appraise(g.customer("Ali Satıcı"));
    const items = [{ output: "appraisal-form", record: offer.id }];
    const reject = () =>
      g.call("stock.appraisal.reject", { appraisal: offer.id });
    reject();
    g.call("outputs.keep", { items });
    g.engine().undo.undo();
    g.change("stock.appraisal", offer, { offered_price: tl(310_000) });
    reject();
    expect(g.text(g.print("appraisal-form", offer.id).html)).toContain(
      "310.000"
    );
    g.call("outputs.keep", { items });
    expect(keptOf(g)).toEqual(["appraisal-form", "appraisal-form"]);
  });

  it("is a reservation's too", () => {
    const { rental } = hired();
    const { id } = rental.add("rental.reservation", {
      customer: rental.driver("Ece Kaya").id,
      vehicle_class: rental.economy.id,
      contact_name: "Ece Kaya",
      phone: "0532 111 22 33",
      pickup_at: "2026-12-28T12:00",
      return_at: "2026-12-30T12:00",
    });
    rental.call("rental.reservation.cancel", {
      reservation: id,
      reason: "Vazgeçti",
    });
    const items = [{ output: "reservation-confirm", record: id }];
    rental.print("reservation-confirm", id);
    expect(keptOf(rental)).toEqual([]);
    rental.call("outputs.keep", { items });
    expect(keptOf(rental)).toEqual(["reservation-confirm"]);
  });

  it("keeps the words of the version that printed it: a whole amount was once written without its kuruş", () => {
    const { rental } = hired();
    const book = (month: string) => {
      const { id } = rental.add("rental.reservation", {
        customer: rental.driver("Ece Kaya").id,
        vehicle_class: rental.economy.id,
        contact_name: "Ece Kaya",
        phone: "0532 111 22 33",
        pickup_at: `2027-${month}-10T12:00`,
        return_at: `2027-${month}-12T12:00`,
      });
      rental.call("rental.reservation.cancel", {
        reservation: id,
        reason: "Vazgeçti",
      });
      return id;
    };
    const paper = (id: string): string =>
      rental.text(rental.print("reservation-confirm", id).html);
    const [old, fresh] = [book("01"), book("02")];
    const whole = /= 1\.800,00 TL/u;
    expect(paper(old)).toMatch(whole);
    rental.call("outputs.keep", {
      items: [{ output: "reservation-confirm", record: old }],
    });
    // As the version before kept it.
    const { changes } = rental
      .engine()
      .db.raw.prepare(
        `UPDATE ${PRINTS} SET data = replace(data, ',00 TL', ' TL') WHERE record_id = ?`
      )
      .run(old);
    expect(changes).toBe(1);
    expect(paper(old)).toMatch(/= 1\.800 TL/u);
    expect(paper(old)).not.toMatch(whole);
    expect(paper(fresh)).toMatch(whole);
  });
});
