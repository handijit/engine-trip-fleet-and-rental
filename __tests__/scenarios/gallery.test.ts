import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { attach, DAY, tl } from "../support/trip";
import type { Row, Trip } from "../support/trip";

type Refusal = { code: string; message: string };
type Invoice = {
  document: {
    accountId: string;
    totals: { payable: number };
    lines: {
      description: string;
      vatRate: number;
      vatAmount: number;
      payableAmount: number;
      exemptionCode: string | null;
      specialVatBase: number | null;
    }[];
  };
  open_amount: number | null;
};

const PARTNER = { kind: "partner" };
const HOOD = {
  partCode: "hood",
  kind: "painted",
  point: { view: "top", x: 500, y: 500 },
};

describe("S07: a vehicle bought after an appraisal and sold", () => {
  it("costs what was paid and spent, and leaves its profit", () => {
    const g = openGallery();
    const seller = g.customer("Satan Kişi");
    const buyer = g.customer("Alan Kişi", { id_no: "10000000146" });
    const offer = g.appraise(seller, {
      plate: "34 ABC 123",
      make: "Fiat",
      model: "Egea",
      model_year: 2021,
      km: 90_000,
      offered_price: tl(800_000),
      findings: JSON.stringify([HOOD]),
    });
    expect(offer).toMatchObject({
      code: "DG-000001",
      title: "Fiat Egea 2021",
      plate: "34 ABC 123",
      state: "open",
      customer_name: "Satan Kişi",
    });
    const egea = g.bought({
      plate: "34 ABC 123",
      seller: seller.id,
      appraisal: offer.id,
      acquired_on: "2026-12-12",
    });
    expect(g.get("stock.appraisal", offer.id)).toMatchObject({
      state: "accepted",
      stock_vehicle: egea.id,
    });
    expect(g.balance(seller)).toBe(-tl(800_000));
    expect(
      g.call<{ marks: { partCode: string }[] }>("vehicles.damage.read", {
        vehicle: egea["vehicle"],
      }).marks
    ).toMatchObject([{ partCode: "hood", kind: "painted" }]);
    for (const lira of [10_000, 15_000, 5_000]) g.spend(egea, lira);
    expect(g.get("stock.vehicle", egea.id)).toMatchObject({
      cost: tl(830_000),
      stock_days: 11,
    });

    const deal = g.open(egea, buyer, 900_000, {
      payment_way: "mixed",
      credit_bank: "Banka",
      credit_amount: tl(400_000),
      credit_status: "applied",
    });
    expect(deal).toMatchObject({
      code: "SD-000001",
      stage: "deposit",
      left: tl(900_000),
    });
    expect(g.get("stock.vehicle", egea.id)["status"]).toBe("reserved");
    const paper = g.call<{ id: string; output: string }>("billing.collect", {
      source: g.dealRef(deal),
      amount: tl(50_000),
      method: "cash",
    });
    expect(paper.output).toBe("down-payment");
    expect(g.text(g.print("down-payment", paper.id).html)).toContain(
      "SD-000001 numaralı araç satışı (34 ABC 123 Fiat Egea 2021) için"
    );
    expect(g.detail(deal)).toMatchObject({
      money: { advance: tl(50_000), open: 0 },
      missing: ["Ruhsat", "Ekspertiz raporu", "Fotoğraf"],
      exemption: "",
    });
    const stage = (more: Record<string, unknown>) =>
      g.refusal("deals.stage", { deal: deal.id, ...more });
    expect(stage({ stage: "credit_pending" })).toBeUndefined();
    expect(stage({ stage: "notary", notaryOn: DAY })).toBe("BLOCKED");
    expect(
      stage({ stage: "notary", creditStatus: "approved", notaryOn: DAY })
    ).toBeUndefined();

    const refused = g.answer<{ code: string; details: { missing: string[] } }>(
      "deals.deliver",
      { deal: deal.id, day: DAY, notaryOn: DAY }
    );
    expect(refused).toMatchObject({
      code: "BLOCKED",
      details: { missing: ["Ruhsat", "Ekspertiz raporu", "Fotoğraf"] },
    });
    g.file(egea);
    expect(g.sharesOf(deal)).toMatchObject({
      isWritten: false,
      rows: [{ role: "gallery", amount: tl(70_000), customer: null }],
    });
    const { invoice, stock } = g.deliver(deal, {
      km: 90_100,
      handed: "2 anahtar, ruhsat, ekspertiz raporu",
    });
    expect(stock).toBeNull();
    expect(g.sharesOf(deal)).toMatchObject({
      isWritten: true,
      rows: [{ role: "gallery", amount: tl(70_000) }],
    });
    expect(g.get("stock.vehicle", egea.id)).toMatchObject({
      status: "sold",
      left_on: DAY,
      km: 90_100,
    });
    expect(g.balance(buyer)).toBe(tl(850_000));
    expect(g.get("deals.deal", deal.id)).toMatchObject({
      paid: tl(50_000),
      left: tl(850_000),
      stage: "delivered",
    });

    // The VAT is on what is left over the purchase (KDV Kanunu md. 23/f).
    const { document, open_amount: owed } = g.call<Invoice>(
      "billing.invoice.detail",
      { invoice }
    );
    expect(owed).toBeNull();
    expect(document.totals.payable).toBe(tl(900_000));
    expect(document.lines).toMatchObject([
      {
        vatRate: 2_000,
        exemptionCode: "812",
        specialVatBase: Math.round(tl(100_000) / 1.2),
        vatAmount: tl(100_000) - Math.round(tl(100_000) / 1.2),
      },
    ]);
    const slip = g.text(g.print("delivery-slip", deal.id).html);
    expect(slip).toContain(
      "34 ABC 123 plakalı araç, 22.12.2026 tarihli noter satışından sonra 22.12.2026 günü 90.100 km'de alıcıya teslim edilmiştir."
    );
    expect(slip).toContain("2 anahtar, ruhsat, ekspertiz raporu");
    const profit = g.text(g.print("profit-statement", deal.id).html);
    expect(profit).toContain("Kâr 70.000,00 TL");
    // A sale that is over does not change, and is not delivered twice.
    expect(
      g.refusal("deals.deal:save", {
        id: deal.id,
        version: g.get("deals.deal", deal.id).version,
        price: tl(950_000),
      })
    ).toBe("WRONG_STATUS");
    expect(
      g.refusal("deals.deliver", { deal: deal.id, day: DAY, notaryOn: DAY })
    ).toBe("WRONG_STATUS");
    expect(g.refusal("deals.cancel", { deal: deal.id, reason: "x" })).toBe(
      "WRONG_STATUS"
    );
  });

  it("asks for a report of the ten days before the sale (Ticaret Yön. md. 16)", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const missingWith = (issued: string | null, more = {}): string[] => {
      const vehicle = g.bought(more);
      g.file(vehicle, issued);
      return g.detail(g.open(vehicle, buyer, 900_000, { notary_on: DAY }))
        .missing;
    };
    expect(missingWith("2026-12-12")).toEqual([]);
    expect(missingWith("2026-12-11")).toEqual([
      "Noter gününden önceki 10 gün içinde alınmış ekspertiz raporu",
    ]);
    expect(missingWith("2026-12-23")).toHaveLength(1);
    expect(missingWith(null)).toEqual(["Ekspertiz raporunun tarihi"]);
    // One over 8 years or 160,000 km needs none, and has no warranty (md. 16, 17).
    expect(missingWith("2026-01-01", { model_year: 2017 })).toEqual([]);
    expect(missingWith("2026-01-01", { model_year: 2018 })).toHaveLength(1);
    expect(missingWith("2026-01-01", { km: 160_001 })).toEqual([]);
    expect(missingWith("2026-01-01", { km: 160_000 })).toHaveLength(1);
    const old = g.bought({ model_year: 2017 });
    attach(g.trip, "trip.stock_vehicle", old.id, "Ruhsat");
    expect(
      g.call<{ missingFile: string[] }>("stock.summary", { vehicle: old.id })
        .missingFile
    ).toEqual(["Fotoğraf"]);
  });
});

describe("S08: a shared and a consigned vehicle", () => {
  it("leaves each partner their part of the profit, and of a loss", () => {
    const g = openGallery();
    const partner = g.customer("Ortak Kişi", PARTNER);
    const buyer = g.customer("Alan Kişi");
    const shared = (): Row => {
      const vehicle = g.bought({
        ownership: "partnership",
        purchase_price: tl(600_000),
        shares: [{ partner: partner.id, share: 4_000 }],
      });
      g.spend(vehicle, 20_000);
      g.file(vehicle);
      return vehicle;
    };
    const deal = g.open(shared(), buyer, 700_000);
    const expected = [
      { role: "partner", amount: tl(32_000), name: "Ortak Kişi" },
      { role: "gallery", amount: tl(48_000), name: null },
    ];
    expect(g.sharesOf(deal).rows).toMatchObject(expected);
    g.deliver(deal);
    expect(g.sharesOf(deal).rows).toMatchObject(expected);
    expect(g.balance(partner)).toBe(-tl(32_000));
    expect(g.text(g.print("profit-statement", deal.id).html)).toContain(
      "Ortak Kişi Ortak payı 32.000,00 TL"
    );
    const lost = g.open(shared(), buyer, 610_000);
    g.deliver(lost);
    expect(g.balance(partner)).toBe(-tl(28_000));
    // Taken back, a loss's part is no more theirs.
    g.call("deals.deliver.reverse", { deal: lost.id, reason: "Yanlış satış" });
    expect(g.balance(partner)).toBe(-tl(32_000));
  });

  it("pays a consigned vehicle's owner and invoices them for the brokerage", () => {
    const g = openGallery();
    const owner = g.customer("Araç Sahibi", { kind: "owner" });
    const buyer = g.customer("Alan Kişi");
    const consigned = (plate: string): Row => {
      const vehicle = g.trip.add("stock.vehicle", {
        plate,
        make: "Fiat",
        model: "Egea",
        model_year: 2021,
        km: 90_000,
        ownership: "consignment",
        acquired_on: DAY,
        consignor: owner.id,
        consignor_price: tl(500_000),
      });
      g.file(vehicle);
      return vehicle;
    };
    const deal = g.open(consigned("34 KNS 12"), buyer, 550_000);
    expect(g.sharesOf(deal).rows).toMatchObject([
      { role: "consignor", amount: tl(500_000), name: "Araç Sahibi" },
      { role: "gallery", amount: tl(50_000) },
    ]);
    const { invoice } = g.deliver(deal);
    expect(g.balance(owner)).toBe(-tl(500_000));
    const { document } = g.call<Invoice>("billing.invoice.detail", { invoice });
    expect(document).toMatchObject({
      accountId: owner.id,
      totals: { payable: tl(50_000) },
      lines: [{ vatRate: 2_000, exemptionCode: null }],
    });
    // The owner owes nothing for it: it was kept from what they are paid.
    const { version } = g.get("billing.invoice", invoice as string);
    g.call("billing.invoice.issue", { invoice, version });
    expect(
      g.call<Invoice>("billing.invoice.detail", { invoice }).open_amount
    ).toBe(0);
    expect(g.text(g.print("invoice", invoice as string).html)).not.toContain(
      "Güncel borç"
    );
    expect(g.text(g.print("profit-statement", deal.id).html)).toContain(
      "Araç sahibine ödenecek -500.000,00 TL"
    );
    // Their statement says what they were paid, not what they paid; a buyer's is the other way.
    const statement = g.text(g.print("account-statement", owner.id).html);
    for (const said of ["Hesap sahibi", "Ödenen", "Alacak", "Bakiye"])
      expect(statement).toContain(said);
    expect(statement).not.toContain("Müşteri");
    expect(g.text(g.print("account-statement", buyer.id).html)).not.toContain(
      "Hesap sahibi"
    );
    // One sold for what its owner gets has no brokerage to invoice.
    const even = g.open(consigned("34 KNS 11"), buyer, 500_000);
    expect(g.deliver(even).invoice).toBeNull();
  });
});

describe("what was paid for a sale", () => {
  /** 1.000.000 TL, with a vehicle of 300.000 TL and 100.000 TL down. */
  const sold = (debt = 0) => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi", { opening_balance: tl(debt) });
    const egea = g.bought();
    g.file(egea);
    const deal = g.open(egea, buyer, 1_000_000, {
      tradein: g.appraise(buyer, { purpose: "tradein" }).id,
      tradein_value: tl(300_000),
    });
    const pay = (of: Row, lira: number) =>
      g.call("billing.collect", {
        source: g.dealRef(of),
        amount: tl(lira),
        method: "wire_transfer",
      });
    pay(deal, 100_000);
    return { ...g, buyer, deal, pay };
  };
  const rowOf = (g: Pick<Trip, "get">, deal: Row) =>
    g.get("deals.deal", deal.id);

  it("tells the down payment, the trade-in and what came after the delivery apart", () => {
    const g = sold();
    const { deal, pay } = g;
    expect(rowOf(g, deal)).toMatchObject({
      paid: tl(100_000),
      left: tl(600_000),
    });
    g.deliver(deal);
    expect(rowOf(g, deal)).toMatchObject({
      paid: tl(100_000),
      left: tl(600_000),
    });
    pay(deal, 250_000);
    // Taken on the customer's own page: it closes the same debt.
    g.call("billing.collect", {
      customer: g.buyer.id,
      amount: tl(50_000),
      method: "cash",
    });
    expect(g.detail(deal).money).toMatchObject({
      advance: tl(100_000),
      tradein: tl(300_000),
      collected: tl(300_000),
      credit: 0,
      elsewhere: 0,
      open: tl(300_000),
      payments: [
        { amount: tl(100_000), isAdvance: true },
        { amount: tl(250_000), isAdvance: false },
        { amount: tl(50_000), isAdvance: false },
      ],
    });
    expect(rowOf(g, deal)).toMatchObject({
      paid: tl(400_000),
      left: tl(300_000),
    });
  });

  it("shows the payments of a sale without a down payment", () => {
    const g = openGallery();
    const egea = g.bought();
    g.file(egea);
    const deal = g.open(egea, g.customer("Alan Kişi"), 900_000);
    g.deliver(deal);
    g.call("billing.collect", {
      source: g.dealRef(deal),
      amount: tl(900_000),
      method: "wire_transfer",
    });
    expect(g.detail(deal).money).toMatchObject({
      advance: 0,
      collected: tl(900_000),
      open: 0,
      payments: [{ amount: tl(900_000), isAdvance: false }],
    });
  });

  it("is paid with its own money before an older debt is", () => {
    const g = sold(100_000);
    g.deliver(g.deal);
    expect(g.detail(g.deal).money).toMatchObject({
      advance: tl(100_000),
      tradein: tl(300_000),
      elsewhere: 0,
      open: tl(600_000),
      payments: [{ amount: tl(100_000), isAdvance: true }],
    });
    // The older debt is still owed beside it.
    expect(g.balance(g.buyer)).toBe(tl(700_000));
  });

  it("takes no more than what is left of the price before the delivery", () => {
    const g = sold();
    const over = (lira: number): Refusal =>
      g.answer<Refusal>("billing.collect", {
        source: g.dealRef(g.deal),
        amount: tl(lira),
        method: "wire_transfer",
      });
    expect(over(600_001)).toMatchObject({
      code: "INVALID",
      message: "Tutar, satışın kalanını (600.000,00 TL) aşıyor.",
    });
    g.pay(g.deal, 600_000);
    expect(over(1).message).toBe("Satış bedelinin tamamı alınmış.");
    expect(rowOf(g, g.deal)).toMatchObject({ left: 0, paid: tl(700_000) });
  });

  it("keeps what was collected when its delivery is taken back", () => {
    const g = sold();
    const { deal, buyer } = g;
    const takeBack = () =>
      g.call("deals.deliver.reverse", { deal: deal.id, reason: "Yanlış" });
    g.deliver(deal);
    g.pay(deal, 150_000);
    takeBack();
    const back = {
      taken: tl(250_000),
      advance: tl(100_000),
      collected: tl(150_000),
      payments: [
        { amount: tl(100_000), isAdvance: true },
        { amount: tl(150_000), isAdvance: false },
      ],
    };
    expect(g.detail(deal).money).toMatchObject(back);
    expect(rowOf(g, deal)).toMatchObject({
      paid: tl(250_000),
      left: tl(450_000),
    });
    expect(g.text(g.print("sale-protocol", deal.id).html)).toMatch(
      /Kalan\s*450\.000,00 TL/
    );
    // Delivered again, and once more: the same money, counted once.
    for (const more of [0, 50_000]) {
      g.deliver(deal);
      if (more > 0) g.pay(deal, more);
      expect(g.detail(deal).money).toMatchObject({
        advance: tl(100_000),
        collected: tl(150_000 + more),
        open: tl(450_000 - more),
      });
      takeBack();
    }
    // A part given back to the buyer is no longer the sale's.
    g.call("billing.pay", {
      customer: buyer.id,
      amount: tl(120_000),
      method: "wire_transfer",
    });
    expect(g.detail(deal).money.taken).toBe(tl(180_000));
    expect(
      g.call("deals.cancel", { deal: deal.id, reason: "Vazgeçti" })
    ).toEqual({ back: tl(180_000) });
    expect(g.balance(buyer)).toBe(-tl(180_000));
  });

  it("is not what is given back of another sale that was cancelled", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const [open, over] = [900_000, 700_000].map((lira) => {
      const deal = g.open(g.bought(), buyer, lira);
      g.call("billing.collect", {
        source: g.dealRef(deal),
        amount: tl(20_000),
        method: "cash",
      });
      return deal;
    }) as [Row, Row];
    g.call("deals.cancel", { deal: over.id, reason: "Vazgeçti" });
    g.call("billing.pay", {
      customer: buyer.id,
      amount: tl(20_000),
      method: "cash",
    });
    expect(g.detail(open).money.taken).toBe(tl(20_000));
  });

  it("says all that was taken as the sale is cancelled after its delivery was taken back", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const egea = g.bought();
    g.file(egea);
    const deal = g.open(egea, buyer, 550_000);
    const pay = (lira: number) =>
      g.call("billing.collect", {
        source: g.dealRef(deal),
        amount: tl(lira),
        method: "cash",
      });
    pay(50_000);
    g.deliver(deal);
    pay(100_000);
    g.call("deals.deliver.reverse", { deal: deal.id, reason: "Yanlış" });
    expect(g.detail(deal).money.taken).toBe(tl(150_000));
    expect(
      g.call("deals.cancel", { deal: deal.id, reason: "Vazgeçti" })
    ).toEqual({ back: tl(150_000) });
    expect(g.balance(buyer)).toBe(-tl(150_000));
  });

  it("prints the protocol again as it was handed out", () => {
    const g = sold();
    const { deal } = g;
    const print = () => g.text(g.print("sale-protocol", deal.id).html);
    const handOut = (): string => {
      const text = print();
      g.call("outputs.keep", {
        items: [{ output: "sale-protocol", record: deal.id }],
      });
      return text;
    };
    expect(handOut()).toContain("100.000,00 TL");
    // Another down payment while the sale is open: other terms, another paper.
    g.pay(deal, 50_000);
    const second = handOut();
    expect(second).toContain("150.000,00 TL");
    expect(second).toContain("550.000,00 TL");
    g.deliver(deal, { km: 90_050 });
    g.pay(deal, 250_000);
    g.clock.now += 2 * 86_400_000;
    expect(print()).toBe(second);
  });

  it("says the down payment alone on a protocol first printed after the delivery", () => {
    const g = sold();
    g.deliver(g.deal);
    g.pay(g.deal, 250_000);
    const text = g.text(g.print("sale-protocol", g.deal.id).html);
    expect(text).toMatch(/Alınan kapora\s*100\.000,00 TL/);
    expect(text).toMatch(/Kalan\s*600\.000,00 TL/);
  });
});

describe("S09: a trade-in", () => {
  it("takes the buyer's vehicle in part payment, and finds who waits for it", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const waiting = g.customer("Bekleyen Kişi");
    const wanted = g.add("wanted.wanted", {
      customer: waiting.id,
      make: "renault",
      model: "CLIO",
      year_min: 2017,
      km_max: 130_000,
    });
    expect(wanted).toMatchObject({
      state: "open",
      matches: 0,
      sought: "renault CLIO · 2017 ve yenisi · en çok 130.000 km",
    });
    const offer = g.appraise(buyer, { purpose: "tradein" });
    const egea = g.bought();
    g.file(egea);
    const deal = g.open(egea, buyer, 900_000, {
      tradein: offer.id,
      tradein_value: tl(300_000),
    });
    expect(deal["left"]).toBe(tl(600_000));
    expect(g.get("stock.appraisal", offer.id)).toMatchObject({
      state: "open",
      deal: deal.id,
    });
    // An offer on a sale waits for it: neither refused, removed nor given to another sale.
    expect(g.refusal("stock.appraisal.reject", { appraisal: offer.id })).toBe(
      "WRONG_STATUS"
    );
    expect(g.remove("stock.appraisal", offer)).toBe("CONFLICT");
    const other = {
      vehicle: g.bought().id,
      buyer: buyer.id,
      price: tl(1_000_000),
    };
    expect(
      g.refusal("deals.deal:save", {
        ...other,
        tradein: offer.id,
        tradein_value: 1,
      })
    ).toBe("CONFLICT");
    const { stock } = g.deliver(deal);
    const taken = g.get("stock.vehicle", stock as string);
    expect(taken).toMatchObject({
      plate: "34 TKS 01",
      purchase_price: tl(300_000),
      purchase_document: "tradein",
      seller: buyer.id,
      status: "in_stock",
    });
    expect(g.balance(buyer)).toBe(tl(600_000));
    expect(g.detail(deal)).toMatchObject({
      money: { open: tl(600_000) },
      tradein: { stockVehicle: stock },
    });
    expect(g.remove("stock.vehicle", taken)).toBe("CONFLICT");
    g.call("billing.collect", {
      source: g.dealRef(deal),
      amount: tl(600_000),
      method: "wire_transfer",
    });
    expect(g.balance(buyer)).toBe(0);

    // The vehicle that came in is what someone waits for.
    expect(g.get("wanted.wanted", wanted.id)).toMatchObject({
      state: "matched",
      matches: 1,
      is_to_tell: true,
    });
    expect(g.today()).toMatchObject({ figures: { wantedToTell: 1 } });
    expect(
      g.today().items.filter(({ group }) => group === "wanted")
    ).toHaveLength(1);
    expect(g.call("wanted.matches", { wanted: wanted.id })).toMatchObject({
      vehicles: [{ id: stock, km: 120_000 }],
    });
    expect(g.call("wanted.matches", { vehicle: stock })).toMatchObject({
      wanted: [{ id: wanted.id, name: "Bekleyen Kişi", isToTell: true }],
    });
    g.call("wanted.told", { wanted: wanted.id });
    expect(g.refusal("wanted.told", { wanted: wanted.id })).toBe(
      "WRONG_STATUS"
    );
    // Told once: what is no news does not ask again, a lower price does.
    g.change("stock.vehicle", taken, { color: "Mavi" });
    expect(g.today().figures["wantedToTell"]).toBe(0);
    g.change("stock.vehicle", taken, { list_price: tl(400_000) });
    expect(g.today().figures["wantedToTell"]).toBe(1);
    g.change("stock.vehicle", taken, { list_price: tl(380_000) });
    expect(g.today().figures["wantedToTell"]).toBe(1);
    g.call("wanted.close", { wanted: wanted.id, reason: "Araç aldı" });
    expect(g.today().figures["wantedToTell"]).toBe(0);
    expect(g.get("wanted.wanted", wanted.id)).toMatchObject({
      state: "closed",
      close_reason: "Araç aldı",
      matches: 0,
    });
  });

  it("goes back whole with a delivery taken back", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const egea = g.bought();
    g.file(egea);
    const deal = g.open(egea, buyer, 900_000, {
      tradein: g.appraise(buyer).id,
      tradein_value: tl(300_000),
      note: "Telefonla konuşuldu",
    });
    const { invoice, stock } = g.deliver(deal);
    const first = g.print("delivery-slip", deal.id).html;
    g.call("deals.deliver.reverse", {
      deal: deal.id,
      reason: "Alıcı vazgeçti",
    });
    expect(g.balance(buyer)).toBe(0);
    expect(g.refusal("stock.vehicle:get", stock)).toBeDefined();
    expect(g.refusal("billing.invoice.detail", { invoice })).toBe("NOT_FOUND");
    expect(g.get("stock.vehicle", egea.id)).toMatchObject({
      status: "reserved",
      left_on: null,
    });
    expect(g.get("deals.deal", deal.id)).toMatchObject({
      stage: "notary",
      note: "Telefonla konuşuldu\nTeslim geri alındı: Alıcı vazgeçti",
    });
    expect(g.sharesOf(deal).isWritten).toBe(false);
    expect(
      g.refusal("deals.deliver.reverse", { deal: deal.id, reason: "x" })
    ).toBe("WRONG_STATUS");
    // Delivered again, its slip is a new paper.
    const again = g.deliver(deal, { handed: "anahtar" });
    expect(g.print("delivery-slip", deal.id).html).not.toBe(first);
    const { version } = g.get("billing.invoice", again.invoice as string);
    g.call("billing.invoice.issue", { invoice: again.invoice, version });
    expect(
      g.refusal("deals.deliver.reverse", { deal: deal.id, reason: "x" })
    ).toBe("BLOCKED");
  });
});
