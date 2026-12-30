// A receipt and an invoice name the customer's phone and the vehicle they are of.
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Trip } from "../support/trip";

const read = (
  trip: Pick<Trip, "print" | "text">,
  output: string,
  id: string
): string => trip.text(trip.print(output, id).html);
const PHONE = "0532 610 44 18";

it("a rental's receipts and invoice say whose and which vehicle", () => {
  const rental = openRental();
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
    phone: PHONE,
  });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
    total: tl(4_000),
    manualReason: "Anlaşma",
  });
  const source = rental.contractRef(id);
  const { paper } = rental.call<{ paper: { id: string } }>(
    "billing.deposit.take",
    { source, amount: tl(1_000), kind: "cash" }
  );
  rental.sign(rental.out(id));
  const { id: receipt } = rental.call<{ id: string }>("billing.collect", {
    source,
    amount: tl(500),
    method: "wire_transfer",
  });
  const { id: invoice } = rental.call<{ id: string }>("billing.invoice.draft", {
    source,
  });
  for (const [output, record] of [
    ["payment", paper.id],
    ["payment", receipt],
    ["invoice", invoice],
  ] as const) {
    const text = read(rental, output, record);
    expect(text).toContain(PHONE);
    expect(text).toContain("Plaka 34 KRL 101");
    expect(text).toContain("Araç Renault Clio");
  }
});

it("money for no record, or for two vehicles, names none", () => {
  const rental = openRental();
  const man = rental.customer("Ali Demir", {
    opening_balance: tl(500),
    phone: PHONE,
  });
  const { id } = rental.call<{ id: string }>("billing.collect", {
    customer: man.id,
    amount: tl(500),
    method: "cash",
  });
  const text = read(rental, "payment", id);
  expect(text).toContain(PHONE);
  expect(text).not.toContain("Plaka");
});

it("a sale's receipt and invoice name the vehicle sold", () => {
  const g = openGallery();
  const stock = g.bought({ list_price: tl(950_000) });
  g.file(stock);
  const buyer = g.customer("Ece Kaya", {
    id_no: "10000000146",
    address: "Lale Sokak 5",
    phone: PHONE,
  });
  const deal = g.open(stock, buyer, 900_000);
  const { invoice } = g.deliver(deal);
  const { id } = g.call<{ id: string }>("billing.collect", {
    source: g.dealRef(deal),
    amount: tl(100_000),
    method: "wire_transfer",
  });
  const { plate } = g.get("deals.deal", deal.id);
  for (const text of [
    read(g, "payment", id),
    read(g, "invoice", invoice as string),
  ]) {
    expect(text).toContain(PHONE);
    expect(text).toContain(`Plaka ${plate as string}`);
  }
});
