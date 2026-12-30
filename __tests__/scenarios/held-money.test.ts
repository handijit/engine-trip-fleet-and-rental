import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

/** The box under a paper: what it says of its own money, by its row's name. */
const boxOf = (trip: Pick<Trip, "print">, output: string, record: string) => {
  const { html } = trip.print(output, record);
  const table = [
    ...html.matchAll(/<table class="hd-totals">.*?<\/table>/gsu),
  ].findLast(([text]) => /<td>(?:Kalan|Geri verilecek)<\/td>/u.test(text));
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
  const reservation = (more: Values = {}) => {
    const { id } = rental.add("rental.reservation", {
      contact_name: "Demir Ltd.",
      phone: "0532 111 22 33",
      customer: firm.id,
      vehicle_class: rental.economy.id,
      pickup_at: "2027-01-10T12:00",
      return_at: "2027-01-12T12:00",
      channel: "phone",
      ...more,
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

const NOTHING_PAID = { Toplam: "4.000,00 TL", Kalan: "4.000,00 TL" };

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
      expect(boxOf(rental, "rental-contract", id)).toEqual(NOTHING_PAID);
      expect(boxOf(rental, "invoice", invoiceOf(source))).toEqual({
        Kalan: "4.000,00 TL",
      });
      // The customer's own page still counts it.
      expect(rental.balance(firm)).toBe(tl(2_500));
    }
  );

  it("has a receipt that speaks of its own money and record alone", () => {
    const { id, pay, rental, reservation, source } = firmRents();
    const said = (receipt: string): string => {
      expect(boxOf(rental, "down-payment", receipt)).toEqual({});
      const text = rental.text(rental.print("down-payment", receipt).html);
      expect(text).not.toMatch(/borcunuz|alacağınız|Bu belge/u);
      return text;
    };
    const booked = reservation();
    const { code } = rental.get("rental.reservation", booked.id);
    expect(said(pay(booked, 2_000))).toContain(
      `adlı müşteriden (0532 155 00 02), ${String(code)} numaralı rezervasyon (Ekonomi, 10.01.2027 12:00 – 12.01.2027 12:00) için 2.000,00 TL`
    );
    // A vehicle already put aside is named itself.
    expect(
      said(
        pay(
          reservation({
            vehicle: rental.clio.id,
            pickup_at: "2027-01-20T12:00",
            return_at: "2027-01-22T12:00",
          }),
          500
        )
      )
    ).toContain("numaralı rezervasyon (34 KRL 101 Renault Clio, 20.01.2027");
    expect(said(pay(source, 1_000))).toContain(
      `${rental.detail(id).code} numaralı kiralama (34 KRL 101 Renault Clio, 22.12.2026 12:00 – 26.12.2026 12:00) için 1.000,00 TL`
    );
  });

  it("is what was paid of the contract and the invoice its own reservation became", () => {
    const { contract, invoiceOf, pay, rental, reservation } = firmRents();
    const booked = reservation();
    pay(booked, 2_000);
    const second = rental.vehicle(rental.economy, { km: 40_000 });
    const id = contract({ reservation: booked.id, vehicle: second.id });
    rental.sign(rental.out(id));
    const said = {
      Toplam: "4.000,00 TL",
      Ödenen: "2.000,00 TL",
      Kalan: "2.000,00 TL",
    };
    expect(boxOf(rental, "rental-contract", id)).toEqual(said);
    const invoice = invoiceOf(rental.contractRef(id));
    // An invoice has said its own total already.
    expect(boxOf(rental, "invoice", invoice)).toEqual({
      Ödenen: said["Ödenen"],
      Kalan: said["Kalan"],
    });
  });

  it("is paid for the first month of a long rental, and for no later one", () => {
    const { contract, pay, rental, reservation } = firmRents();
    const booked = reservation();
    pay(booked, 2_000);
    const second = rental.vehicle(rental.economy, { km: 40_000 });
    const id = contract({
      kind: "long_term",
      endsAt: "2027-12-22T12:00",
      reservation: booked.id,
      total: tl(20_000),
      vehicle: second.id,
    });
    rental.sign(rental.out(id));
    rental.go("2027-01-23T12:00");
    rental.trip.restart();
    rental.call("rental.longTerm.accrue");
    const boxes = rental
      .detail(id)
      .invoices.map(({ id: invoice }) => boxOf(rental, "invoice", invoice))
      .toSorted((one, other) =>
        String(one["Kalan"]).localeCompare(String(other["Kalan"]))
      );
    expect(boxes).toEqual([
      {
        Ödenen: "2.000,00 TL",
        Kalan: "18.000,00 TL",
      },
      { Kalan: "20.000,00 TL" },
    ]);
  });

  it("pays its own rental first; what is left of it, the oldest debts", () => {
    const { contract, id, pay, rental } = firmRents();
    const second = rental.vehicle(rental.economy, { km: 40_000 });
    const other = contract({ vehicle: second.id });
    // 5.000 TL ahead of a rental of 4.000.
    pay(rental.contractRef(other), 5_000);
    rental.sign(rental.out(other));
    rental.sign(rental.out(id));
    expect(boxOf(rental, "rental-contract", other)).toEqual({
      Toplam: "4.000,00 TL",
      Ödenen: "4.000,00 TL",
      Kalan: "0,00 TL",
    });
    // 500 TL of the 1.000 left paid what was owed from before, 500 this one.
    expect(boxOf(rental, "rental-contract", id)).toEqual({
      Toplam: "4.000,00 TL",
      Ödenen: "500,00 TL",
      Kalan: "3.500,00 TL",
    });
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
    expect(boxOf(rental, "rental-contract", id)).toEqual(NOTHING_PAID);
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
    expect(boxOf(rental, "rental-contract", id)).toEqual({
      Toplam: "4.000,00 TL",
      Ödenen: "1.500,00 TL",
      Kalan: "2.500,00 TL",
    });
  });

  it("is not on another sale's delivery slip", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi", { opening_balance: tl(500) });
    const vehicle = g.bought();
    g.file(vehicle);
    const first = g.open(vehicle, buyer, 900_000);
    const second = g.open(g.bought(), buyer, 700_000);
    g.call("billing.collect", {
      source: { type: "trip.deal", id: second.id },
      amount: tl(20_000),
      method: "cash",
    });
    g.deliver(first);
    expect(boxOf(g, "delivery-slip", first.id)).toEqual({
      Toplam: "900.000,00 TL",
      Kalan: "900.000,00 TL",
    });
  });

  it("is a line of its own sale's protocol, which has no box", () => {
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
    expect(boxOf(g, "sale-protocol", first.id)).toEqual({});
    const paper = g
      .print("sale-protocol", first.id)
      .html.replaceAll(/<[^>]+>/gu, " ")
      .replaceAll(/\s+/gu, " ");
    expect(paper).toContain("Satış bedeli 900.000,00 TL");
    expect(paper).toContain("Alınan kapora 50.000,00 TL");
    expect(paper).toContain("Kalan 850.000,00 TL");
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
  expect(boxOf(rental, "rental-contract", id)).toEqual(NOTHING_PAID);
});

/**
 * A cancelled rental left the customer money, and a rental whose cut deposit was given back is owed
 * 3.000 TL: the paper said "1.000 alacağınız" (the account's), not what is left of the rental.
 */
it("a paper says what is left of its own rental, whatever the account says", () => {
  const { contract, firm, id, pay, rental, source } = firmRents();
  pay(source, 1_000);
  const second = rental.vehicle(rental.economy, { km: 40_000 });
  const other = contract({ vehicle: second.id });
  pay(rental.contractRef(other), 4_000);
  rental.sign(rental.out(id));
  // The account: 500 + 4.000 owed, 5.000 paid.
  expect(rental.balance(firm)).toBe(-tl(500));
  expect(boxOf(rental, "rental-contract", id)).toEqual({
    Toplam: "4.000,00 TL",
    Ödenen: "1.000,00 TL",
    Kalan: "3.000,00 TL",
  });
  expect(rental.detail(id).money.own).toMatchObject({
    paid: tl(1_000),
    left: tl(3_000),
  });
});
