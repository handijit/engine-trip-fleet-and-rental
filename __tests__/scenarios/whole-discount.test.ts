import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, tl } from "../support/trip";
import type { Row, Values } from "../support/trip";

type Discount = Readonly<{ amount: number }> | Readonly<{ rate: number }>;
type Priced = {
  total: number;
  gross: number;
  discount: Discount | null;
  discountAmount: number;
  discountStays: string | null;
};
type Invoice = {
  document: {
    totals: { payable: number };
    lines: { vatAmount: number; specialVatBase: number | null }[];
  };
};

/** A rental of 4.000 TL, with its shorter ways. */
const rented = (more: Values = {}) => {
  const rental = openRental();
  const man = rental.customer("Ali Demir");
  const { id } = rental.save({
    isConsumer: false,
    customer: man.id,
    drivers: [{ customer: rental.driver("Can Demir").id }],
    total: tl(4_000),
    manualReason: "Anlaştık",
    ...more,
  });
  const read = () =>
    rental.call<Priced>("rental.contract.detail", { contract: id });
  const give = (discount: Discount | null) =>
    rental.answer<{ code?: string; message?: string }>(
      "rental.contract.discount",
      { contract: id, discount }
    );
  const paper = (output: string, record = id) =>
    rental.text(rental.print(output, record).html);
  return { rental, man, id, read, give, paper };
};

describe("a discount of a whole rental", () => {
  it("is an amount or a percent, off what is owed and on the contract", () => {
    const { rental, man, id, read, give, paper } = rented();
    expect(paper("rental-contract")).not.toContain("İskonto");
    give({ rate: 1_000 });
    expect(read()).toMatchObject({
      gross: tl(4_000),
      total: tl(3_600),
      discountAmount: tl(400),
      discountStays: null,
    });
    const written = paper("rental-contract");
    for (const part of ["4.000,00", "İskonto (%10)", "400,00", "3.600,00"])
      expect(written).toContain(part);
    rental.sign(rental.out(id));
    expect(rental.balance(man)).toBe(tl(3_600));
    give({ amount: tl(250) });
    expect(rental.balance(man)).toBe(tl(3_750));
    expect(rental.list("rental.contract").rows[0]).toMatchObject({
      billed: tl(3_750),
      discount_amount: tl(250),
      left: tl(3_750),
    });
    give(null);
    expect(rental.balance(man)).toBe(tl(4_000));
    expect(read()).toMatchObject({ discount: null, total: tl(4_000) });
  });

  it("is never more than the price, nor below nought", () => {
    const { rental, give } = rented();
    expect(give({ amount: tl(4_000.01) })).toMatchObject({ code: "INVALID" });
    expect(give({ rate: 10_001 })).toMatchObject({ code: "INVALID" });
    expect(give({ amount: 0 })).toMatchObject({ code: "INVALID" });
    expect(give({ amount: tl(4_000) }).code).toBeUndefined();
    expect(rental.list("rental.contract").rows[0]).toMatchObject({
      total: 0,
    });
  });

  it("follows the price: a percent is of the longer rental, an amount stays", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const totals = (
      [{ rate: 1_000 }, { amount: tl(300) }] satisfies Discount[]
    ).map((discount) => {
      const { id } = rental.save({
        isConsumer: false,
        vehicle: rental.vehicle(rental.economy, { km: 40_000 }).id,
        customer: rental.customer("Kiracı").id,
        drivers: [{ customer: rental.driver("Sürücü").id }],
        discount,
      });
      rental.sign(rental.out(id));
      const preview = rental.call("rental.extend.preview", {
        contract: id,
        endsAt: "2026-12-27T12:00",
      });
      rental.call("rental.extend", {
        contract: id,
        endsAt: "2026-12-27T12:00",
      });
      return { preview, total: rental.detail(id).total };
    });
    expect(totals).toMatchObject([
      { preview: { gross: tl(5_000), total: tl(4_500) }, total: tl(4_500) },
      { preview: { gross: tl(5_000), total: tl(4_700) }, total: tl(4_700) },
    ]);
  });

  it("goes with what the return takes off, the two said as one figure", () => {
    const { rental, man, id, read, give, paper } = rented();
    give({ amount: tl(400) });
    rental.sign(rental.out(id));
    rental.go("2026-12-25T12:00");
    const slip = rental.back(id);
    rental.sign(slip);
    rental.call("rental.return.close", {
      contract: id,
      rentCut: { amount: tl(600), reason: "Erken döndü" },
    });
    expect(read()).toMatchObject({ gross: tl(4_000), total: tl(3_000) });
    expect(rental.balance(man)).toBe(tl(3_000));
    expect(rental.list("rental.contract").rows[0]).toMatchObject({
      discount_amount: tl(1_000),
      total: tl(3_000),
    });
    // The contract the renter signed is printed again as it was.
    expect(paper("rental-contract")).toContain("Toplam 3.600,00 TL");
  });

  it("is on the invoice, and stays once that is issued", () => {
    const { rental, id, read, give } = rented();
    give({ rate: 1_000 });
    rental.sign(rental.out(id));
    rental.go("2026-12-26T12:00");
    rental.sign(rental.back(id));
    rental.call("rental.return.close", {
      contract: id,
      items: [{ kind: "cleaning", amount: tl(300), note: "Yıkama" }],
    });
    const [{ id: invoice, payable } = { id: "", payable: 0 }] =
      rental.detail(id).invoices;
    // The wash is no part of the rent the discount was given on.
    expect(payable).toBe(tl(3_900));
    const { version } = rental.get("billing.invoice", invoice);
    rental.call("billing.invoice.issue", { invoice, version });
    expect(give({ rate: 2_000 })).toMatchObject({ code: "BLOCKED" });
    expect(read().discountStays).toMatch(/^Faturası kesilen/);
  });

  it("of a month is a percent, given before the vehicle is", () => {
    const { rental, man, id, give, read } = rented({
      kind: "long_term",
      total: tl(20_000),
      endsAt: "2027-02-22T12:00",
    });
    expect(give({ amount: tl(1_000) })).toMatchObject({ code: "INVALID" });
    give({ rate: 500 });
    expect(read().total).toBe(tl(19_000));
    rental.sign(rental.out(id));
    expect(rental.balance(man)).toBe(tl(19_000));
    expect(give({ rate: 1_000 })).toMatchObject({ code: "BLOCKED" });
  });

  it("goes from the reservation to the contract, and is undone in one step", () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const reservation = rental.add("rental.reservation", {
      contact_name: "Ayşe Kaya",
      phone: "0532 610 44 18",
      vehicle_class: rental.economy.id,
      pickup_at: "2026-12-22T12:00",
      return_at: "2026-12-26T12:00",
      channel: "phone",
    });
    const row = (): Row => rental.get("rental.reservation", reservation.id);
    rental.call("rental.reservation.discount", {
      reservation: reservation.id,
      discount: { rate: 2_500 },
    });
    expect(row()).toMatchObject({
      quoted_gross: tl(4_000),
      quoted_total: tl(3_000),
      discount_amount: tl(1_000),
    });
    expect(
      rental.text(rental.print("reservation-confirm", reservation.id).html)
    ).toContain("İskonto (%25)");
    const man = rental.driver("Ayşe Kaya");
    const { id } = rental.save({
      isConsumer: false,
      reservation: reservation.id,
      customer: man.id,
      drivers: [{ customer: man.id }],
    });
    expect(rental.detail(id).total).toBe(tl(3_000));
    expect(
      rental.refusal("rental.reservation.discount", {
        reservation: reservation.id,
        discount: null,
      })
    ).toBe("BLOCKED");
  });

  it("does not lower the deposit asked", () => {
    const { rental, id, give } = rented({ isConsumer: true });
    const before = rental.detail(id).money;
    give({ rate: 5_000 });
    expect(rental.detail(id).money).toMatchObject({
      depositAsked: before.depositAsked,
      depositMost: before.depositMost,
    });
  });
});

describe("a discount of a sale", () => {
  const sold = (price: number, more: Values = {}) => {
    const g = openGallery();
    const vehicle = g.bought(more);
    g.file(vehicle);
    const buyer = g.customer("Alan Kişi", { id_no: "10000000146" });
    const deal = g.open(vehicle, buyer, price);
    const give = (discount: Discount | null, why = "") =>
      g.answer<{ code?: string }>("deals.discount", {
        deal: deal.id,
        discount,
        belowMinReason: why,
      });
    return { g, vehicle, buyer, deal, give };
  };

  it("lowers what the buyer owes, the profit and the taxed part, never the purchase price", () => {
    const { g, vehicle, buyer, deal, give } = sold(1_000_000);
    give({ rate: 500 });
    expect(g.get("deals.deal", deal.id)).toMatchObject({
      price: tl(1_000_000),
      net: tl(950_000),
      left: tl(950_000),
      discount_amount: tl(50_000),
    });
    const protocol = g.text(g.print("sale-protocol", deal.id).html);
    for (const part of ["1.000.000,00", "İskonto (%5)", "950.000,00"])
      expect(protocol).toContain(part);
    const { invoice } = g.deliver(deal);
    expect(g.balance(buyer)).toBe(tl(950_000));
    expect(g.sharesOf(deal)).toMatchObject({
      price: tl(950_000),
      cost: tl(800_000),
      rows: [{ amount: tl(150_000) }],
    });
    expect(g.get("stock.vehicle", vehicle.id)["purchase_price"]).toBe(
      tl(800_000)
    );
    const { document } = g.call<Invoice>("billing.invoice.detail", { invoice });
    expect(document.totals.payable).toBe(tl(950_000));
    // 150.000 TL over the purchase, its VAT inside (KDV Kanunu md. 23/f).
    expect(
      document.lines.reduce((sum, { vatAmount }) => sum + vatAmount, 0)
    ).toBe(tl(25_000));
    expect(give(null)).toMatchObject({ code: "BLOCKED" });
  });

  it("asks why under the least price, and may sell under the purchase price", () => {
    const { g, deal, give } = sold(900_000, { min_price: tl(850_000) });
    expect(give({ amount: tl(120_000) })).toMatchObject({ code: "INVALID" });
    give({ amount: tl(120_000) }, "Hasarlı çıktı");
    const { invoice } = g.deliver(deal);
    const { document } = g.call<Invoice>("billing.invoice.detail", { invoice });
    expect(document.totals.payable).toBe(tl(780_000));
    expect(document.lines.every(({ vatAmount }) => vatAmount === 0)).toBe(true);
  });
});

describe("what is left of a sale in parts", () => {
  const PARTS = [
    { dueOn: "2027-01-22", amount: tl(300_000) },
    { dueOn: "2027-02-22", amount: tl(300_000) },
    { dueOn: "2027-03-22", amount: tl(300_000) },
  ];
  const parted = () => {
    const g = openGallery();
    const vehicle = g.bought();
    g.file(vehicle);
    const buyer = g.customer("Alan Kişi", { id_no: "10000000146" });
    const deal = g.open(vehicle, buyer, 900_000);
    const write = (installments: typeof PARTS) =>
      g.refusal("deals.installments", { deal: deal.id, installments });
    const parts = () =>
      g.call<{ installments: Record<string, unknown>[] }>("deals.detail", {
        deal: deal.id,
      }).installments;
    const waiting = () =>
      g.today().items.filter(({ group }) => group === "installments");
    return { g, buyer, deal, write, parts, waiting };
  };

  it("stands on Bugün on the day of each, and a payment closes the first", () => {
    const { g, buyer, deal, write, parts, waiting } = parted();
    expect(write(PARTS)).toBeUndefined();
    g.deliver(deal);
    expect(g.balance(buyer)).toBe(tl(900_000));
    expect(waiting()).toEqual([]);
    g.days(31);
    expect(waiting()).toHaveLength(1);
    g.call("billing.collect", {
      source: g.dealRef(deal),
      amount: tl(300_000),
      method: "card",
    });
    expect(waiting()).toEqual([]);
    expect(parts().map(({ open }) => open)).toEqual([
      0,
      tl(300_000),
      tl(300_000),
    ]);
  });

  it("a later discount comes off the last ones", () => {
    const { g, deal, write, parts } = parted();
    write(PARTS);
    g.call("deals.discount", {
      deal: deal.id,
      discount: { amount: tl(350_000) },
      belowMinReason: "Anlaştık",
    });
    expect(parts()).toMatchObject([
      { dueOn: "2027-01-22", amount: tl(300_000) },
      { dueOn: "2027-02-22", amount: tl(250_000) },
    ]);
  });

  it("is refused over what is left, or with its days out of order", () => {
    const { write } = parted();
    expect(write([{ dueOn: "2027-01-22", amount: tl(900_001) }])).toBe(
      "INVALID"
    );
    expect(write(PARTS.toReversed())).toBe("INVALID");
    expect(write([{ dueOn: "2026-12-01", amount: tl(1) }])).toBe("INVALID");
    expect(write([{ dueOn: DAY, amount: tl(1) }])).toBeUndefined();
  });
});
