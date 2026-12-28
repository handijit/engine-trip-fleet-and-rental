import { describe, expect, it } from "vitest";

import { openRental } from "../support/rental";
import { attach, price, tl } from "../support/trip";
import type { Values } from "../support/trip";

const NOW = "2026-12-22T12:00";
const mark = (partCode: string, kind: string) => ({
  partCode,
  kind,
  size: "small",
});
describe("a rental from its reservation to its closing (S01)", () => {
  it("prices, gives, takes back, charges the differences and gives the rest back", () => {
    const rental = openRental({ classMore: { deposit_amount: tl(3_000) } });
    const { call, economy, clio } = rental;
    rental.prices([[economy, [1_200, 1_000, 900, 800, 700]]]);
    const seat = rental.add("rates.extra", {
      name: "Bebek koltuğu",
      sale_price: price(50),
      per: "day",
    });
    const veli = rental.driver("Veli Kaya");
    const ayse = rental.driver("Ayşe Kaya", { id_no: "20000000046" });
    const booking = rental.add("rental.reservation", {
      contact_name: "Veli Kaya",
      phone: veli["phone"],
      customer: veli.id,
      vehicle_class: economy.id,
      pickup_at: NOW,
      return_at: "2026-12-27T12:00",
      channel: "phone",
    });
    expect(booking).toMatchObject({
      status: "pending",
      quoted_total: tl(5_000),
      is_plate_missing: true,
    });
    const { id, code } = rental.save({
      reservation: booking.id,
      customer: veli.id,
      endsAt: "2026-12-27T12:00",
      drivers: [{ customer: veli.id }, { customer: ayse.id }],
      extras: [{ extra: seat.id, qty: 1 }],
    });
    expect(rental.detail(id)).toMatchObject({
      code: "KS-000001",
      status: "draft",
      isRegulated: true,
      total: tl(5_250),
      price: { days: 5, tier: "4–6 gün", rental: tl(5_000) },
      reservation: { id: booking.id },
      drivers: [{ name: "Veli Kaya" }, { name: "Ayşe Kaya" }],
      money: { depositAsked: tl(3_000), depositMost: tl(3_000) },
    });
    expect(rental.get("rental.reservation", booking.id)).toMatchObject({
      status: "converted",
      contract: id,
    });
    expect(
      rental.refusal("rental.handover.out", {
        contract: id,
        km: 40_000,
        fuel: 6,
      })
    ).toBe("BLOCKED");
    call("billing.deposit.take", {
      source: rental.contractRef(id),
      kind: "card_hold",
      amount: tl(3_000),
      holdRef: "P-1",
    });
    const slip = rental.out(id, {
      fuel: 6,
      marks: [mark("front_bumper", "scratched"), mark("hood", "dented")],
      checklist: [{ name: "Çekme halatı", isThere: false }],
    });
    rental.sign(slip);
    expect(rental.detail(id)).toMatchObject({
      status: "open",
      money: { open: tl(5_250), held: tl(3_000) },
      notices: [{ kind: "start", status: "pending" }],
    });
    expect(rental.get("vehicles.vehicle", clio.id)["state"]).toBe("rented");

    rental.go("2026-12-27T15:00");
    expect(rental.today().items.map(({ text }) => text)).toContain(
      "Dönüşü 27.12.2026 12:00 idi"
    );
    const slipIn = rental.back(id, {
      km: 41_800,
      fuel: 4,
      marks: [mark("rear_bumper", "dented")],
      isClean: false,
    });
    const compared = call<{
      driven: number;
      differences: { kind: string; amount: number | null; text: string }[];
    }>("rental.return.compare", { contract: id });
    expect(compared.driven).toBe(1_800);
    expect(compared.differences).toEqual([
      { kind: "extra_km", text: "300 km aşım", amount: tl(600) },
      { kind: "fuel", text: "2/8 eksik, yaklaşık 12,5 litre", amount: null },
      { kind: "late_return", text: "3 saat geç, 1 ek gün", amount: tl(1_000) },
      {
        kind: "damage",
        text: expect.stringContaining("Ezik") as string,
        amount: null,
      },
      { kind: "cleaning", text: "Araç kirli döndü", amount: null },
    ]);
    const paper = rental.text(rental.print("handover-slip", slipIn).html);
    expect(paper).toContain("Teslim belgesine göre yeni hasar: Arka tampon");
    expect(paper).toContain("300 km aşım (600,00 TL)");
    rental.sign(slipIn);

    const damage = {
      kind: "damage",
      amount: tl(400),
      outsideCover: "driver",
    };
    const items = [
      { kind: "extra_km", amount: tl(600) },
      { kind: "fuel", amount: tl(500) },
      { kind: "late_return", amount: tl(1_000) },
      damage,
    ];
    expect(rental.refusal("rental.return.close", { contract: id, items })).toBe(
      "BLOCKED"
    );
    expect(rental.detail(id).charges).toEqual([]);
    attach(rental.trip, "trip.rental_contract", id, "expert_report");
    // The differences, the cut, the collection and the hold let go are one: a refused part of it
    // leaves nothing of the others.
    const end = (deposit: Values, collect: Values) => ({
      contract: id,
      items,
      deposit: { cut: tl(2_500), giveBack: true, ...deposit },
      collect: { amount: tl(5_250), method: "card", ...collect },
    });
    const refused = (deposit: Values, collect: Values = {}) =>
      rental.answer<{ code: string; fields: { field: string }[] }>(
        "rental.return.close",
        end(deposit, collect)
      );
    expect(refused({})).toMatchObject({
      code: "BLOCKED",
      fields: [{ field: "deposit.isTold" }],
    });
    expect(refused({ isTold: true, cut: tl(3_001) })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "deposit.amount" }],
    });
    expect(refused({ isTold: true }, { method: "cash" })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "collect.method" }],
    });
    expect(refused({ isTold: true }, { amount: tl(5_251) })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "collect.amount" }],
    });
    expect(rental.detail(id)).toMatchObject({
      isSettled: false,
      charges: [],
      invoices: [],
      money: { open: tl(5_250), held: tl(3_000) },
    });
    const { papers, isClosed } = call<{
      papers: { output: string }[];
      isClosed: boolean;
    }>("rental.return.close", end({ isTold: true }, {}));
    expect(isClosed).toBe(true);
    expect(papers.map(({ output }) => output)).toEqual(["payment", "payment"]);
    expect(rental.detail(id)).toMatchObject({
      isSettled: true,
      invoices: [{ payable: tl(7_350), isFinal: false }],
    });
    expect(rental.detail(id)).toMatchObject({
      status: "closed",
      money: {
        open: 0,
        held: 0,
        deposits: [{ status: "released", captured: tl(2_500) }],
      },
      notices: [{ kind: "start" }, { kind: "end" }],
    });
    expect(rental.balance(veli)).toBe(0);
    expect(rental.list("rental.contract", { search: code }).rows).toMatchObject(
      [{ state: "closed", open_amount: 0, party_name: "Veli Kaya" }]
    );
  });
});

describe("a commercial renter's account, deposit and invoice (S14)", () => {
  it("keeps the deposit off the debt and writes no debt by the invoice", () => {
    const rental = openRental();
    const { call, economy } = rental;
    rental.prices([[economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const seat = rental.add("rates.extra", {
      name: "Bebek koltuğu",
      sale_price: price(50),
      per: "day",
    });
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
      opening_balance: tl(500),
    });
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
      extras: [{ extra: seat.id, qty: 1 }],
    });
    const source = rental.contractRef(id);
    call("billing.collect", { source, amount: tl(1_000), method: "cash" });
    const { deposit } = call<{ deposit: string }>("billing.deposit.take", {
      source,
      kind: "cash",
      amount: tl(5_000),
    });
    rental.sign(rental.out(id));
    expect(rental.balance(firm)).toBe(tl(3_700));
    rental.go("2026-12-26T12:00");
    rental.sign(rental.back(id, { km: 41_500 }));
    call("rental.return.close", {
      contract: id,
      items: [{ kind: "extra_km", amount: tl(600) }],
    });
    expect(rental.balance(firm)).toBe(tl(4_300));
    call("billing.deposit.capture", {
      deposit,
      amount: tl(600),
      reason: "Km aşımı",
    });
    expect(rental.balance(firm)).toBe(tl(3_700));
    call("billing.collect", {
      customer: firm.id,
      amount: tl(3_700),
      method: "wire_transfer",
    });
    expect(rental.balance(firm)).toBe(0);
    call("billing.deposit.refund", { deposit, method: "cash" });
    // Nothing is owed or held any more: the rental closed by itself.
    expect(rental.detail(id)).toMatchObject({
      status: "closed",
      money: { open: 0, held: 0 },
    });
    // The deposit's return written by mistake is taken back: it is held, and the rental open again.
    call("billing.deposit.reverse", { deposit, reason: "Verilmedi" });
    expect(rental.detail(id)).toMatchObject({
      status: "returned",
      isSettled: true,
      money: { held: tl(4_400) },
    });
    call("rental.return.close", {
      contract: id,
      deposit: { giveBack: true, method: "cash" },
    });
    expect(rental.detail(id).status).toBe("closed");
    const [invoice] = rental.detail(id).invoices;
    expect(invoice?.payable).toBe(tl(4_800));
    const { number } = call<{ number: string }>("billing.invoice.issue", {
      invoice: invoice?.id,
      version: 1,
    });
    expect(number).toMatch(/^SFT/);
    expect(rental.balance(firm)).toBe(0);
  });

  it("cuts an e-invoice's number for who is registered for it", () => {
    const rental = openRental();
    const { call, economy } = rental;
    rental.prices([[economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
    });
    // Marked later, on the card.
    const card = rental.change("party.account", firm, { e_invoice: true });
    expect(card["e_invoice"]).toBe(true);
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: man.id }],
    });
    rental.sign(rental.out(id));
    rental.go("2026-12-26T12:00");
    rental.sign(rental.back(id, { km: 41_500 }));
    call("rental.return.close", { contract: id });
    const [invoice] = rental.detail(id).invoices;
    expect(
      call<{ number: string }>("billing.invoice.issue", {
        invoice: invoice?.id,
        version: 1,
      }).number
    ).toMatch(/^EFT/);
  });
});

describe("an invoice's draft of a rent that changes", () => {
  const firmRental = () => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
    });
    const values = {
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
      endsAt: "2026-12-25T12:00",
      total: tl(2_700),
      manualReason: "Pazarlık",
    };
    const { id } = rental.save(values);
    const draft = () =>
      rental.call<{ id: string; version: number }>("billing.invoice.draft", {
        source: rental.contractRef(id),
      });
    return { ...rental, draft, id, values };
  };

  it("follows a contract saved again, for its new renter", () => {
    const { call, customer, detail, draft, id, save, values } = firmRental();
    draft();
    const other = customer("Kaya Ltd.", {
      kind: "company",
      tax_number: "1234567890",
    });
    // The end moved to ten days: the typed 2.700 TL went, the list's price came.
    save({
      ...values,
      id,
      version: detail(id).version,
      customer: other.id,
      endsAt: "2027-01-01T12:00",
      total: null,
      manualReason: "",
    });
    expect(detail(id)).toMatchObject({
      total: tl(10_000),
      isPriceManual: false,
      manualReason: "",
    });
    const { invoices } = detail(id);
    expect(invoices).toMatchObject([{ payable: tl(10_000), isFinal: false }]);
    expect(
      call("billing.invoice.detail", { invoice: invoices[0]?.id })
    ).toMatchObject({ document: { accountId: other.id } });
  });

  it("follows an extension, which writes none where none was", () => {
    const { call, detail, draft, get, id, out, sign } = firmRental();
    sign(out(id));
    call("rental.extend", { contract: id, endsAt: "2026-12-26T12:00" });
    expect(detail(id).invoices).toEqual([]);
    const first = draft();
    call("rental.extend", { contract: id, endsAt: "2026-12-27T12:00" });
    // What was agreed, 2.700 TL, and the list's two days more.
    expect(detail(id).invoices).toMatchObject([
      { payable: tl(4_700), isFinal: false },
    ]);
    const renewed = detail(id).invoices[0]?.id as string;
    const version = get("billing.invoice", renewed)["version"];
    expect(renewed).not.toBe(first.id);
    call("billing.invoice.issue", { invoice: renewed, version });
    call("rental.extend", { contract: id, endsAt: "2026-12-28T12:00" });
    expect(detail(id).invoices).toMatchObject([
      { payable: tl(4_700), isFinal: true },
    ]);
  });
});

describe("a rent cut at the return", () => {
  /** A company's rental of four days, 4.000 TL, back early. */
  const early = (paid = 0) => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
    });
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
    });
    rental.sign(rental.out(id));
    const source = rental.contractRef(id);
    if (paid > 0)
      rental.call("billing.collect", {
        source,
        amount: tl(paid),
        method: "wire_transfer",
      });
    const draft = () =>
      rental.call<{ id: string; version: number }>("billing.invoice.draft", {
        source,
      });
    const back = (): void => {
      rental.go("2026-12-25T12:00");
      rental.sign(rental.back(id));
    };
    const close = (more: Record<string, unknown> = {}) =>
      rental.call<{ overInvoiced: number; isClosed: boolean }>(
        "rental.return.close",
        {
          contract: id,
          rentCut: { amount: tl(1_000), reason: "Erken iade" },
          ...more,
        }
      );
    return { ...rental, back, close, draft, firm, id };
  };

  it("prepares the invoice's draft anew, for whom it was made out to", () => {
    const { back, call, close, customer, detail, draft, id } = early();
    const { id: old, version } = draft();
    const other = customer("Kaya Ltd.", {
      kind: "company",
      tax_number: "1234567890",
    });
    call("billing.invoice.recipient", {
      invoice: old,
      version,
      customer: other.id,
    });
    back();
    expect(close().overInvoiced).toBe(0);
    const { invoices } = detail(id);
    expect(invoices).toMatchObject([{ payable: tl(3_000), isFinal: false }]);
    expect(
      call("billing.invoice.detail", { invoice: invoices[0]?.id })
    ).toMatchObject({ document: { accountId: other.id } });
  });

  it("keeps whom the draft is made out to when the rental is extended", () => {
    const { call, customer, detail, draft, id } = early();
    const { id: invoice, version } = draft();
    const other = customer("Kaya Ltd.", {
      kind: "company",
      tax_number: "1234567890",
    });
    call("billing.invoice.recipient", {
      invoice,
      version,
      customer: other.id,
    });
    call("rental.extend", { contract: id, endsAt: "2026-12-28T12:00" });
    const { invoices, total } = detail(id);
    expect(invoices).toMatchObject([{ payable: total, isFinal: false }]);
    expect(
      call("billing.invoice.detail", { invoice: invoices[0]?.id })
    ).toMatchObject({ document: { accountId: other.id } });
  });

  it("leaves an issued invoice as printed, says what it is over by, and is invoiced anew", () => {
    const { back, call, close, detail, draft, id } = early();
    const { id: invoice, version } = draft();
    call("billing.invoice.issue", { invoice, version });
    back();
    expect(call("rental.return.compare", { contract: id })).toMatchObject({
      issuedRent: tl(4_000),
    });
    expect(close().overInvoiced).toBe(tl(1_000));
    expect(detail(id).invoices).toMatchObject([
      { id: invoice, payable: tl(4_000), isFinal: true },
    ]);
    call("billing.invoice.cancel", { invoice });
    const { id: again } = draft();
    expect(detail(id).invoices.find((each) => each.id === again)?.payable).toBe(
      tl(3_000)
    );
  });

  it("gives back the rent paid ahead with the closing, or nothing is written", () => {
    const { back, balance, close, detail, firm, id, refusal } = early(4_000);
    back();
    expect(
      refusal("rental.return.close", {
        contract: id,
        rentCut: { amount: tl(1_000), reason: "Erken iade" },
        refund: { amount: tl(1_001), method: "cash" },
      })
    ).toBe("INVALID");
    expect(detail(id)).toMatchObject({ total: tl(4_000), isSettled: false });
    expect(
      close({ refund: { amount: tl(1_000), method: "wire_transfer" } }).isClosed
    ).toBe(true);
    expect(balance(firm)).toBe(0);
  });
});

describe("a vehicle back as it left (S15)", () => {
  /** A company's rental of four days, paid before the vehicle left. */
  const paid = (backAt: string) => {
    const rental = openRental();
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const firm = rental.customer("Demir Ltd.", {
      kind: "company",
      tax_number: "9876543217",
    });
    const { id } = rental.save({
      customer: firm.id,
      isConsumer: false,
      drivers: [{ customer: rental.driver("Ali Demir").id }],
    });
    const { id: movement } = rental.call<{ id: string }>("billing.collect", {
      source: rental.contractRef(id),
      amount: tl(4_000),
      method: "card",
    });
    rental.out(id);
    rental.go(backAt);
    const { isClosed } = rental.call<{ isClosed: boolean }>(
      "rental.handover.in",
      { contract: id, km: 40_500, fuel: 8 }
    );
    return { id, isClosed, movement, rental };
  };

  it("closes by itself, its invoice prepared, and opens again with its money taken back", () => {
    const { id, isClosed, movement, rental } = paid("2026-12-26T12:00");
    expect(isClosed).toBe(true);
    expect(rental.detail(id)).toMatchObject({
      status: "closed",
      isSettled: true,
      invoices: [{ payable: tl(4_000), isFinal: false }],
    });
    // Closed, it no longer waits on Bugün for the renter's copies.
    expect(
      rental.today().items.filter(({ group }) => group === "papers")
    ).toEqual([]);
    rental.call("billing.collect.reverse", { movement, reason: "Kart iptal" });
    expect(rental.detail(id)).toMatchObject({
      status: "returned",
      money: { open: tl(4_000) },
    });
    // Money taken on the customer's page closes it as well.
    rental.call("billing.collect", {
      customer: rental.get("rental.contract", id)["customer"],
      amount: tl(4_000),
      method: "wire_transfer",
    });
    expect(rental.detail(id).status).toBe("closed");
  });

  it("a day early waits for the user: a discount may be given", () => {
    const { id, isClosed, rental } = paid("2026-12-25T12:00");
    expect(isClosed).toBe(false);
    expect(
      rental.call<{ earlyDays: number }>("rental.return.compare", {
        contract: id,
      }).earlyDays
    ).toBe(1);
    expect(rental.detail(id)).toMatchObject({
      status: "returned",
      isSettled: false,
    });
  });
});
