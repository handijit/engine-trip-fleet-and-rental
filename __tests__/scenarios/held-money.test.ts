import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

/** The box under a paper: what it says of the account, by its row's name. */
const boxOf = (trip: Pick<Trip, "print">, output: string, record: string) => {
  const { html } = trip.print(output, record);
  const table = /<table class="hd-totals hd-account">.*?<\/table>/su.exec(html);
  return Object.fromEntries(
    [
      ...(table?.[0] ?? "").matchAll(
        /<tr><td>(.*?)<\/td><td class="num">(.*?)<\/td><\/tr>/gsu
      ),
    ].map(([, name, value]) => [name, value])
  );
};

/** A company that owes 500 TL from before and rents a vehicle for 4 days at 1.000. */
const firmRents = () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
    tax_office: "Kadıköy",
    address: "Sanayi Cad. 5",
    city: "İstanbul",
    district: "Kadıköy",
    opening_balance: tl(500),
  });
  const man = rental.driver("Ali Demir");
  const contract = (values: Values = {}) =>
    rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
      ...values,
    }).id;
  const reservation = () => {
    const { id } = rental.add("rental.reservation", {
      contact_name: "Demir Ltd.",
      phone: "0532 111 22 33",
      customer: firm.id,
      vehicle_class: rental.economy.id,
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
      channel: "phone",
    });
    return { type: "trip.reservation", id };
  };
  const pay = (source: Values, lira: number): string =>
    rental.call<{ id: string }>("billing.collect", {
      source,
      amount: tl(lira),
      method: "cash",
    }).id;
  const invoiceOf = (source: Values): string =>
    rental.call<{ id: string }>("billing.invoice.draft", { source }).id;
  const id = contract();
  return {
    contract,
    firm,
    id,
    invoiceOf,
    pay,
    rental,
    reservation,
    source: rental.contractRef(id),
  };
};

const OWES_500 = {
  "Önceki borcunuz": "500,00 TL borçlu",
  "Bu belge": "4.000,00 TL",
  "Toplam borcunuz": "4.500,00 TL borçlu",
};

describe("the kapora of another record", () => {
  it.each(["before", "after"])(
    "is on no contract's or invoice's box, taken %s the vehicle left",
    (when) => {
      const { firm, id, invoiceOf, pay, rental, reservation, source } =
        firmRents();
      const other = reservation();
      if (when === "before") pay(other, 2_000);
      rental.sign(rental.out(id));
      if (when === "after") pay(other, 2_000);
      expect(boxOf(rental, "rental-contract", id)).toEqual(OWES_500);
      expect(boxOf(rental, "invoice", invoiceOf(source))).toEqual(OWES_500);
      // The customer's own page still counts it.
      expect(rental.balance(firm)).toBe(tl(2_500));
    }
  );

  it("leaves the receipt of this one's alone", () => {
    const { pay, rental, reservation, source } = firmRents();
    pay(reservation(), 2_000);
    expect(boxOf(rental, "down-payment", pay(source, 1_000))).toMatchObject({
      "Önceki borcunuz": "500,00 TL borçlu",
      Ödenen: "1.000,00 TL",
      "Toplam alacağınız": "500,00 TL",
    });
  });

  it("counts for what its own rental used of it", () => {
    const { contract, id, pay, rental } = firmRents();
    const second = rental.vehicle(rental.economy, { km: 40_000 });
    const other = contract({ vehicle: second.id });
    // 5.000 TL ahead of a rental of 4.000: 1.000 of it waits.
    pay(rental.contractRef(other), 5_000);
    rental.sign(rental.out(other));
    rental.sign(rental.out(id));
    expect(boxOf(rental, "rental-contract", id)).toEqual(OWES_500);
  });

  it("is no debt once it was given back over the customer's page", () => {
    const { firm, id, pay, rental, reservation } = firmRents();
    pay(reservation(), 2_000);
    rental.call("billing.pay", {
      customer: firm.id,
      amount: tl(1_500),
      method: "cash",
    });
    rental.sign(rental.out(id));
    expect(boxOf(rental, "rental-contract", id)).toEqual(OWES_500);
  });

  it("is the customer's own credit once its reservation is cancelled", () => {
    const { id, pay, rental, reservation } = firmRents();
    const other = reservation();
    pay(other, 2_000);
    rental.call("rental.reservation.cancel", {
      reservation: other.id,
      reason: "Vazgeçti",
    });
    rental.sign(rental.out(id));
    expect(boxOf(rental, "rental-contract", id)).toMatchObject({
      "Toplam borcunuz": "2.500,00 TL borçlu",
    });
  });

  it("is not on another sale's protocol", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi", { opening_balance: tl(500) });
    const [first, second] = [900_000, 700_000].map((lira) =>
      g.open(g.bought(), buyer, lira)
    ) as [Row, Row];
    for (const [deal, lira] of [
      [first, 50_000],
      [second, 20_000],
    ] as const)
      g.call("billing.collect", {
        source: { type: "trip.deal", id: deal.id },
        amount: tl(lira),
        method: "cash",
      });
    expect(boxOf(g, "sale-protocol", first.id)).toMatchObject({
      "Önceki borcunuz": "500,00 TL borçlu",
      Ödenen: "50.000,00 TL",
      "Toplam alacağınız": "49.500,00 TL",
    });
  });
});

it("a rental's deposit is on no box: it is no payment until it is cut", () => {
  const { contract, id, rental } = firmRents();
  const second = rental.vehicle(rental.economy, { km: 40_000 });
  rental.call("billing.deposit.take", {
    source: rental.contractRef(contract({ vehicle: second.id })),
    amount: tl(1_000),
    kind: "cash",
  });
  rental.sign(rental.out(id));
  expect(boxOf(rental, "rental-contract", id)).toEqual(OWES_500);
});
