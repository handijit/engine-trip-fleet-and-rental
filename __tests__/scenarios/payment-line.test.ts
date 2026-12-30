// "Ödeme için": the company's accounts stand on the papers a customer pays by, and on no other.
import { BANK_ACCOUNTS_SETTING } from "@handijitcom/engine-kit";
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Trip } from "../support/trip";

const ACCOUNTS = [
  {
    bank: "Örnek Bankası",
    iban: "TR33 0006 1005 1978 6457 8413 26",
    holder: "",
    isShown: true,
  },
  {
    bank: "Gizli Banka",
    iban: "TR32 0010 0099 9990 1234 5678 90",
    holder: "",
    isShown: false,
  },
];
const IBAN = "TR33 0006 1005 1978 6457 8413 26";

/** The papers that say where to pay, among those given. */
const paidBy = (
  trip: Pick<Trip, "print" | "text">,
  papers: Readonly<Record<string, string>>
): string[] =>
  Object.entries(papers)
    .filter(([output, record]) => {
      const text = trip.text(
        trip.print(output.split(" ")[0] as string, record).html
      );
      expect(text).not.toContain("Gizli Banka");
      return text.includes(IBAN) && text.includes("Örnek Bankası");
    })
    .map(([output]) => output);

it("stands on a rental's papers, not on its receipt; a paper handed out before stays as it was", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
  });
  const rent = (startsAt: string, endsAt: string): string =>
    rental.save({
      customer: firm.id,
      isConsumer: false,
      startsAt,
      endsAt,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
    }).id;
  const before = rent("2026-12-22T12:00", "2026-12-24T12:00");
  rental.sign(rental.out(before));
  expect(paidBy(rental, { "rental-contract": before })).toEqual([]);

  rental.setting(BANK_ACCOUNTS_SETTING, ACCOUNTS);
  expect(paidBy(rental, { "rental-contract": before })).toEqual([]);

  const out = rental.back(before);
  const { id: receipt } = rental.call<{ id: string }>("billing.collect", {
    source: rental.contractRef(before),
    amount: tl(500),
    method: "cash",
  });
  const later = rent("2027-01-22T12:00", "2027-01-24T12:00");
  expect(
    paidBy(rental, {
      "rental-contract": later,
      "pre-information": later,
      "handover-slip": out,
      payment: receipt,
      "vehicle-card": rental.clio.id,
      "privacy-notice": firm.id,
    })
  ).toEqual(["rental-contract", "pre-information", "handover-slip"]);
});

it("stands on a sale's papers, not on the inner profit statement", () => {
  const g = openGallery();
  g.setting(BANK_ACCOUNTS_SETTING, ACCOUNTS);
  const stock = g.bought({ list_price: tl(950_000) });
  g.file(stock);
  const buyer = g.customer("Ece Kaya", {
    id_no: "10000000146",
    address: "Lale Sokak 5",
  });
  const deal = g.open(stock, buyer, 900_000);
  g.deliver(deal);
  expect(
    paidBy(g, {
      "sale-protocol": deal.id,
      "delivery-slip": deal.id,
      "profit-statement": deal.id,
      "price-card": stock.id,
    })
  ).toEqual(["sale-protocol", "delivery-slip"]);
});
