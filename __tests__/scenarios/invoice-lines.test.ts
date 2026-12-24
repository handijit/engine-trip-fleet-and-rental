import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sample";
import { expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";

/** An amount as it is printed, in kuruş; a price has up to four decimals. */
const amountOf = (text: string): number =>
  Math.round(
    Number(
      (/-?[\d.]+(?:,\d+)?(?= TL)/u.exec(text)?.[0] ?? "0")
        .replaceAll(".", "")
        .replace(",", ".")
    ) * 10_000
  ) / 100;

/** The lines of an invoice as the customer reads them. */
const linesOf = (html: string) =>
  [
    ...(
      /<thead><tr><th>#<\/th>.*?<tbody>(.*?)<\/tbody>/su.exec(html)?.[1] ?? ""
    ).matchAll(/<tr>(.*?)<\/tr>/gsu),
  ].map(([, row = ""]) => {
    const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gsu)].map(
      ([, cell = ""]) => cell
    );
    const [, , name = "", quantity = "", price = "", off = "", , amount = ""] =
      cells;
    return {
      name,
      unit: quantity.replace(/^[\d.,]+\s*/u, ""),
      quantity: Number(
        (/^[\d.,]+/u.exec(quantity)?.[0] ?? "")
          .replaceAll(".", "")
          .replace(",", ".")
      ),
      price: amountOf(price),
      discount: amountOf(off),
      amount: amountOf(amount),
    };
  });

/** Quantity × unit price − discount is the line's amount, but for the rounding of the price. */
const expectSums = (html: string): ReturnType<typeof linesOf> => {
  const lines = linesOf(html);
  expect(lines.length).toBeGreaterThan(0);
  for (const { name, quantity, price, discount, amount } of lines) {
    expect(amount, name).toBeGreaterThan(0);
    expect(
      Math.abs(quantity * price - discount - amount),
      `${name}: ${String(quantity)} × ${String(price)} − ${String(discount)} = ${String(amount)}`
    ).toBeLessThanOrEqual(0.5 + quantity * 0.005 + 1e-6);
  }
  return lines;
};

it.each([
  ["rental", RENTAL_SAMPLE, ["stock", "wanted", "deals"]],
  ["gallery", GALLERY_SAMPLE, ["rates", "rental", "charges"]],
] as const)(
  "every line of the %s sample's invoices adds up",
  { timeout: 60_000 },
  (_, sample, left) => {
    const trip = openTrip({
      program: defineTripProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) => !(left as readonly string[]).includes(module)
        ),
      }),
      sector: { sample },
    });
    trip.call("sample.load");
    const { rows } = trip.list("billing.invoice", { limit: 100 });
    expect(rows.length).toBeGreaterThan(0);
    for (const { id } of rows) expectSums(trip.print("invoice", id).html);
  }
);

it("a rental's days, extras and charges add up on its invoice", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_111, 1_111, 1_111, 1_111, 1_111]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
    tax_office: "Kadıköy",
    address: "Sanayi Cad. 5",
    city: "İstanbul",
    district: "Kadıköy",
  });
  const man = rental.driver("Ali Demir");
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: man.id }],
  });
  rental.sign(rental.out(id));
  const { id: invoice } = rental.call<{ id: string }>("billing.invoice.draft", {
    source: rental.contractRef(id),
  });
  const [days] = expectSums(rental.print("invoice", invoice).html);
  // 1.111 TL a day with its VAT of 20 %.
  expect(days).toMatchObject({ unit: "gün", quantity: 4 });
  expect(days?.price).toBeCloseTo(92_583.33, 1);
});

it("an extra is invoiced at its card's rate, the days at the general one", () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_200, 1_200, 1_200, 1_200, 1_200]]]);
  const extra = (name: string, vat_rate: number) =>
    rental.add("rates.extra", {
      name,
      sale_price: tl(110) * 100,
      per: "rental",
      vat_rate,
      active: true,
    });
  const man = rental.driver("Ali Demir");
  const { id } = rental.save({
    customer: man.id,
    drivers: [{ customer: man.id }],
    extras: [
      { extra: extra("Yol kitabı", 1_000).id, qty: 1 },
      { extra: extra("Bağış", 0).id, qty: 1 },
    ],
  });
  rental.sign(rental.out(id));
  const { id: invoice } = rental.call<{ id: string }>("billing.invoice.draft", {
    source: rental.contractRef(id),
  });
  const { vat_total: vat, version } = rental.get("billing.invoice", invoice);
  // 4 × 1.200 TL with 20 % inside, 110 TL with 10 %, 110 TL without.
  expect(vat).toBe(tl(800) + tl(10));
  expect(() =>
    rental.call("billing.invoice.issue", { invoice, version })
  ).not.toThrow();
});

it("a sale's line adds up, of a notary's vehicle and of a dealer's", () => {
  for (const purchase_document of ["notary", "dealer_margin", "invoice"]) {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi", {
      id_kind: "tckn",
      id_no: "10000000146",
      address: "Lale Sokak 5",
      city: "İstanbul",
      district: "Kadıköy",
    });
    const vehicle = g.bought({ purchase_document });
    g.file(vehicle);
    const deal = g.open(vehicle, buyer, 912_345);
    g.call("billing.collect", {
      source: { type: "trip.deal", id: deal.id },
      amount: tl(912_345),
      method: "wire_transfer",
    });
    const { invoice } = g.deliver(deal);
    const [line] = expectSums(g.print("invoice", invoice as string).html);
    expect(line?.quantity).toBe(1);
  }
});
