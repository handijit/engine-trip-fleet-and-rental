import {
  defineTripProgram,
  distribute,
  MODULE_LIST,
  outsideRules,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

import { openGallery } from "../support/gallery";
import { DRIVER } from "../support/rental";
import { attach, DAY, openTrip, tl } from "../support/trip";
import type { Values } from "../support/trip";

type Refusal = {
  code: string;
  message: string;
  fields?: { field: string }[];
};
const NOBODY = "01a29c60-c4ab-72df-a30b-c0333d2ffc6a";
const itemsOf = (g: ReturnType<typeof openGallery>, group: string) =>
  g.today().items.filter((item) => item.group === group);

describe("the distribution", () => {
  it("gives the kuruş left over to the largest share", () => {
    const terms = {
      ownership: "partnership",
      price: 1_000,
      cost: 0,
      consignorPrice: 0,
      consignor: "",
      gallery: "g",
      shares: [
        { account: "a", share: 3_333 },
        { account: "b", share: 3_334 },
        { account: "g", share: 3_333 },
      ],
    } as const;
    expect(distribute(terms)).toEqual([
      { account: "a", role: "partner", amount: 333 },
      { account: "b", role: "partner", amount: 334 },
      { account: "g", role: "gallery", amount: 333 },
    ]);
    const lost = distribute({ ...terms, price: 0, cost: 1_000 });
    expect(lost.reduce((sum, { amount }) => sum + amount, 0)).toBe(-1_000);
  });
});

describe("the regulation's report and warranty", () => {
  it("are asked of a vehicle whose year and km are not known", () => {
    expect(outsideRules({ modelYear: null, km: null }, DAY)).toBe("");
    expect(outsideRules({ modelYear: null, km: 160_001 }, DAY)).not.toBe("");
  });
});

describe("an appraisal", () => {
  it("without a value or a plate speaks of neither", () => {
    const g = openGallery();
    const offer = g.appraise(g.customer("Araç Sahibi"), {
      offered_price: null,
      plate: null,
      valid_until: DAY,
    });
    const waiting = itemsOf(g, "appraisals");
    expect(waiting).toMatchObject([
      {
        title: "Renault Clio 2018 · Araç Sahibi",
        text: "Değerlendirme bugün geçerliliğini yitiriyor",
      },
    ]);
    expect(waiting[0]).not.toHaveProperty("amount");
    g.change("stock.appraisal", offer, { offered_price: tl(300_000) });
    expect(
      g.call("outputs.render", { output: "appraisal-form", record: offer.id })
    ).toMatchObject({ fileName: { of: "Renault Clio 2018" } });
  });

  it("is kept until its day, changes while it is open and says what the plate was worth", () => {
    const g = openGallery();
    const owner = g.customer("Araç Sahibi");
    const offer = g.appraise(owner, { purpose: "purchase", note: "Temiz" });
    expect(itemsOf(g, "appraisals")).toHaveLength(0);
    g.change("stock.appraisal", offer, { valid_until: "2026-12-24" });
    expect(itemsOf(g, "appraisals")).toMatchObject([
      {
        title: `${offer["plate"] as string} · ${owner["name"] as string}`,
        text: "Verilen değer 24.12.2026 gününe kadar geçerli",
      },
    ]);
    g.days(2);
    expect(itemsOf(g, "appraisals")).toMatchObject([
      { text: "Verilen değer bugün geçerliliğini yitiriyor" },
    ]);
    g.days(1);
    expect(g.get("stock.appraisal", offer.id)["state"]).toBe("expired");
    const listed = (filters: Values) =>
      g.list("stock.appraisal", { filters }).total;
    expect(listed({ state: ["expired"] })).toBe(1);
    expect(listed({ state: ["open"] })).toBe(0);
    expect(listed({ purpose: ["purchase"], customer: [owner.id] })).toBe(1);
    const again = g.appraise(owner, { plate: null, vin: null });
    expect(again["plate"]).toBeNull();
    // Its line on Bugün is named as its page is: by the plate, or by the vehicle.
    g.change("stock.appraisal", again, {
      valid_until: g.today().day,
      make: "Ford",
      model: "Focus",
      model_year: 2023,
    });
    expect(itemsOf(g, "appraisals")).toMatchObject([
      { title: `Ford Focus 2023 · ${owner["name"] as string}` },
    ]);
    expect(
      g.call("stock.appraisal.history", { plate: "34 tks 01" })
    ).toMatchObject([
      { code: "DG-000001", customer: "Araç Sahibi", offered: tl(300_000) },
    ]);
    expect(
      g.call("stock.appraisal.history", {
        plate: "34TKS01",
        except: offer.id,
      })
    ).toEqual([]);
    g.call("stock.appraisal.reject", { appraisal: offer.id, note: "Pahalı" });
    expect(g.get("stock.appraisal", offer.id)).toMatchObject({
      state: "rejected",
      note: "Temiz · Pahalı",
    });
    g.call("stock.appraisal.reject", { appraisal: again.id });
    const { version } = g.get("stock.appraisal", offer.id);
    expect(
      g.refusal("stock.appraisal:save", { id: offer.id, version, km: 1 })
    ).toBe("WRONG_STATUS");
    expect(
      g.refusal("stock.vehicle:save", {
        plate: "34 TKS 01",
        make: "Renault",
        model: "Clio",
        acquired_on: DAY,
        purchase_price: 1,
        appraisal: offer.id,
      })
    ).toBe("WRONG_STATUS");
    expect(g.remove("stock.appraisal", offer)).toBeUndefined();
    expect(g.refusal("stock.appraisal.reject", { appraisal: NOBODY })).toBe(
      "NOT_FOUND"
    );
  });

  it("has a form that is no expert report", () => {
    const g = openGallery();
    const owner = g.customer("Araç Sahibi");
    const offer = g.appraise(owner, {
      note: "Lastikler yeni",
      findings: JSON.stringify([
        { partCode: "hood", kind: "scratched", size: "small" },
      ]),
    });
    const text = g.text(g.print("appraisal-form", offer.id).html);
    expect(text).toContain(
      "Verilen değer 300.000,00 TL , 29.12.2026 gününe kadar geçerlidir. Bu form ekspertiz raporu değildir ve alım taahhüdü doğurmaz; araçta yeni bir hasar bulunursa değer yeniden belirlenir."
    );
    expect(text).toContain("Lastikler yeni");
    expect(
      g.refusal("stock.appraisal:save", {
        customer: owner.id,
        make: "a",
        model: "b",
        valid_until: DAY,
        findings: '[{"kind":"?"}]',
      })
    ).toBe("INVALID");
    const unpriced = g.appraise(owner, { offered_price: null, km: null });
    expect(
      g.refusal("outputs.render", {
        output: "appraisal-form",
        record: unpriced.id,
      })
    ).toBe("INVALID");
    expect(
      g.refusal("outputs.render", { output: "appraisal-form", record: NOBODY })
    ).toBe("NOT_FOUND");
  });

  it("is open again when the vehicle did not come, its papers the vehicle's while it did", () => {
    const g = openGallery();
    const owner = g.customer("Araç Sahibi");
    const offer = g.appraise(owner, { findings: null });
    attach(g.trip, "trip.appraisal", offer.id, "Fotoğraf");
    const vehicle = g.bought({ plate: "34 TKS 01", appraisal: offer.id });
    expect(
      g.call<{ missingFile: string[] }>("stock.summary", {
        vehicle: vehicle.id,
      }).missingFile
    ).toEqual(["Ruhsat", "Ekspertiz raporu"]);
    expect(g.remove("stock.appraisal", offer)).toBe("CONFLICT");
    expect(g.remove("stock.vehicle", vehicle)).toBeUndefined();
    expect(g.get("stock.appraisal", offer.id)).toMatchObject({
      state: "open",
      stock_vehicle: null,
    });
  });

  it("writes its marks once on a vehicle that is the fleet's too", () => {
    const g = openGallery();
    const kind = g.vehicleClass("Ekonomi");
    const clio = g.vehicle(kind, { plate: "34 TKS 01" });
    const offer = g.appraise(g.customer("Araç Sahibi"), {
      findings: JSON.stringify([{ partCode: "hood", kind: "dented" }]),
    });
    const take = () => g.bought({ plate: "34 TKS 01", appraisal: offer.id });
    g.remove("stock.vehicle", take());
    take();
    expect(
      g.call<{ marks: unknown[] }>("vehicles.damage.read", {
        vehicle: clio.id,
      }).marks
    ).toHaveLength(1);
  });
});

describe("a cancelled sale", () => {
  it("keeps its vehicle: its page still says which one it was", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const egea = g.bought();
    const deal = g.open(egea, buyer, 900_000);
    g.call("deals.cancel", { deal: deal.id, reason: "Vazgeçti" });
    expect(g.remove("stock.vehicle", egea)).toBe("CONFLICT");
    expect(g.detail(deal)).toBeDefined();
  });

  it("of the vehicle taken in part payment keeps that delivery", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const offer = g.appraise(buyer, { purpose: "tradein" });
    const egea = g.bought();
    g.file(egea);
    const deal = g.open(egea, buyer, 900_000, {
      tradein: offer.id,
      tradein_value: tl(300_000),
    });
    const { stock } = g.deliver(deal);
    const next = g.open(
      g.get("stock.vehicle", stock as string),
      g.customer("Başka Kişi"),
      400_000
    );
    g.call("deals.cancel", { deal: next.id, reason: "Vazgeçti" });
    expect(
      g.refusal("deals.deliver.reverse", { deal: deal.id, reason: "Yanlış" })
    ).toBe("BLOCKED");
  });
});

describe("a wanted vehicle", () => {
  it("says what is looked for, and closes on its last day", () => {
    const g = openGallery();
    const customer = g.customer("Bekleyen Kişi").id;
    const sought = (values: Values): unknown =>
      g.add("wanted.wanted", { customer, ...values })["sought"];
    expect(sought({ year_min: 2018, year_max: 2020 })).toBe("2018–2020");
    expect(sought({ year_min: 2018, year_max: 2018 })).toBe("2018");
    expect(
      sought({ year_max: 2018, fuel: "diesel", transmission: "automatic" })
    ).toBe("2018 ve eskisi · Dizel · Otomatik");
    expect(sought({ budget_max: tl(500_000) })).toBe("En çok 500.000,00 TL");
    const issues = (values: Values) =>
      g
        .answer<Refusal>("wanted.wanted:save", { customer, ...values })
        .fields?.map(({ field }) => field);
    expect(issues({})).toEqual(["make"]);
    expect(issues({ year_min: 2020, year_max: 2018 })).toEqual(["year_max"]);

    const fiat = g.add("wanted.wanted", {
      customer,
      make: "Fiat",
      body: "sedan",
      expires_on: "2026-12-23",
      note: "Acele",
    });
    g.bought({ body: "sedan" });
    expect(g.get("wanted.wanted", fiat.id)["is_to_tell"]).toBe(true);
    const listed = (filters: Values, search = "") =>
      g.list("wanted.wanted", { filters, search }).total;
    expect(listed({ "to-tell": true })).toBe(1);
    expect(listed({ "to-tell": false, customer: [customer] })).toBe(4);
    expect(listed({ state: ["matched"] }, "bekleyen")).toBeGreaterThan(0);
    g.days(2);
    expect(g.get("wanted.wanted", fiat.id)).toMatchObject({
      state: "closed",
      close_reason: "Süresi doldu",
    });
    g.change("wanted.wanted", fiat, { expires_on: null });
    g.call("wanted.close", { wanted: fiat.id, reason: "Vazgeçti" });
    expect(g.refusal("wanted.close", { wanted: fiat.id, reason: "x" })).toBe(
      "WRONG_STATUS"
    );
    const { version } = g.get("wanted.wanted", fiat.id);
    expect(
      g.refusal("wanted.wanted:save", { id: fiat.id, version, note: "" })
    ).toBe("WRONG_STATUS");
    expect(g.remove("wanted.wanted", fiat)).toBeUndefined();
    expect(g.refusal("wanted.matches", { wanted: NOBODY })).toBe("NOT_FOUND");
  });
});

describe("S10: the wanted list", () => {
  it("asks to tell each customer once, and another when the price comes down to them", () => {
    const g = openGallery();
    const wait = (name: string, budget: number, make = "Fiat") =>
      g.add("wanted.wanted", {
        customer: g.customer(name).id,
        make,
        budget_max: tl(budget),
      });
    const rich = wait("Bir", 1_000_000);
    const careful = wait("İki", 850_000);
    wait("Üç", 2_000_000, "Volvo");
    const toTell = () =>
      g
        .list("wanted.wanted", { filters: { "to-tell": true } })
        .rows.map(({ id }) => id)
        .sort();
    const egea = g.bought({ list_price: tl(900_000) });
    expect(toTell()).toEqual([rich.id]);
    g.change("stock.vehicle", egea, { location: "Salon" });
    g.call("wanted.told", { wanted: rich.id });
    g.change("stock.vehicle", egea, { list_price: tl(950_000) });
    expect(toTell()).toEqual([]);
    g.change("stock.vehicle", egea, { list_price: tl(840_000) });
    expect(toTell()).toEqual([rich.id, careful.id].sort());
    // Promised to a buyer it is nobody's to hear of; the sale fallen through, it is again.
    const deal = g.open(egea, g.customer("Alan"), 840_000);
    expect(toTell()).toEqual([]);
    g.call("deals.cancel", { deal: deal.id, reason: "Vazgeçti" });
    expect(toTell()).toHaveLength(2);
  });
});

describe("a sale", () => {
  it("asks why it is under the least price, and is of a vehicle in stock", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const vehicle = g.bought({ min_price: tl(850_000) });
    const save = (values: Values) =>
      g.answer<Refusal>("deals.deal:save", {
        vehicle: vehicle.id,
        buyer: buyer.id,
        price: tl(900_000),
        ...values,
      });
    expect(save({ price: tl(840_000) })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "below_min_reason" }],
    });
    const fields = (values: Values) =>
      save(values).fields?.map(({ field }) => field);
    expect(fields({ tradein: g.appraise(buyer).id })).toEqual([
      "tradein_value",
    ]);
    expect(fields({ tradein_value: 1 })).toEqual(["tradein"]);
    expect(
      fields({ payment_way: "credit", credit_amount: tl(900_001) })
    ).toEqual(["credit_amount"]);
    expect(
      fields({
        tradein: g.appraise(buyer, { plate: null }).id,
        tradein_value: 1,
      })
    ).toEqual(["tradein"]);
    const deal = g.open(vehicle, buyer, 840_000, {
      below_min_reason: "Eski müşteri",
      payment_way: "credit",
      credit_bank: "Banka",
    });
    expect(deal["below_min_reason"]).toBe("Eski müşteri");
    expect(save({}).code).toBe("CONFLICT");
    expect(
      g.refusal("deals.deal:save", {
        id: deal.id,
        version: deal.version,
        vehicle: g.bought().id,
      })
    ).toBe("INVALID");
    // Over the least price the reason goes, as the bank does without a credit.
    expect(
      g.change("deals.deal", deal, {
        price: tl(860_000),
        payment_way: "secure_payment",
      })
    ).toMatchObject({ below_min_reason: null, credit_bank: null });
    expect(
      g.refusal("deals.stage", { deal: deal.id, stage: "credit_pending" })
    ).toBe("INVALID");
    // The notary's day may not be known yet: the delivery asks it.
    expect(
      g.refusal("deals.stage", { deal: deal.id, stage: "notary" })
    ).toBeUndefined();
    expect(g.remove("deals.deal", deal)).toBe("CONFLICT");
    expect(
      g.refusal("stock.returnToOwner", { vehicle: vehicle.id, day: DAY })
    ).toBe("WRONG_STATUS");
  });

  it("cancelled gives the vehicle back, keeping the report's fee at most", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const vehicle = g.bought();
    const deal = g.open(vehicle, buyer, 900_000, { notary_on: "2026-12-24" });
    const source = g.dealRef(deal);
    g.call("billing.collect", { source, amount: tl(20_000), method: "cash" });
    const cancel = { deal: deal.id, reason: "Kredisi çıkmadı" };
    expect(
      g.refusal("deals.cancel", { ...cancel, reportFee: tl(20_001) })
    ).toBe("INVALID");
    expect(g.call("deals.cancel", { ...cancel, reportFee: tl(3_000) })).toEqual(
      { back: tl(17_000) }
    );
    expect(g.balance(buyer)).toBe(-tl(17_000));
    expect(g.get("stock.vehicle", vehicle.id)["status"]).toBe("in_stock");
    expect(g.get("deals.deal", deal.id)).toMatchObject({
      stage: "cancelled",
      cancel_reason: "Kredisi çıkmadı",
      left: 0,
    });
    expect(
      g.refusal("billing.collect", { source, amount: 1, method: "cash" })
    ).toBe("WRONG_STATUS");
    expect(g.refusal("billing.invoice.draft", { source })).toBe("CONFLICT");
    expect(g.text(g.print("sale-protocol", deal.id).html)).toContain("İPTAL");
    g.call("billing.pay", {
      customer: buyer.id,
      amount: tl(17_000),
      method: "cash",
    });
    expect(g.balance(buyer)).toBe(0);
    const again = g.open(vehicle, buyer, 900_000);
    expect(
      g.call("deals.cancel", { deal: again.id, reason: "Vazgeçti" })
    ).toEqual({ back: 0 });
    expect(g.refusal("deals.detail", { deal: NOBODY })).toBe("NOT_FOUND");
  });

  it("has a protocol that is no contract of sale (KTK md. 20/d)", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi", {
      id_no: "10000000146",
      address: "Lale Sokak 5",
    });
    const vehicle = g.bought({ damage_record: "Tramer 5.000 TL" });
    g.file(vehicle);
    const deal = g.open(vehicle, buyer, 900_000, {
      tradein: g.appraise(buyer).id,
      tradein_value: tl(300_000),
      notary_on: "2026-12-24",
    });
    const text = g.text(g.print("sale-protocol", deal.id).html);
    for (const part of [
      "Bu belge satış sözleşmesi değildir ve aracın mülkiyetini devretmez. Satış yalnız noterde yapılır.",
      "Kapora satış bedelinden düşülür. Cayma parası değildir.",
      "yetki belgesi no 34-1234",
      "Aracın bilinen boya, değişen ve hasar bilgisi: Tramer 5.000 TL. Ekspertiz raporu: EKS-7, 22.12.2026.",
      "satıştan sonra 3 ay ya da 5.000 kilometre işletmenin garantisindedir",
      "Renault Clio 2018",
      "600.000,00 TL",
    ])
      expect(text).toContain(part);
    const old = g.bought({ model_year: 2015, km: null });
    attach(g.trip, "trip.stock_vehicle", old.id, "Ekspertiz raporu");
    const bare = g.text(
      g.print("sale-protocol", g.open(old, buyer, 200_000).id).html
    );
    expect(bare).toContain(
      "garantinin kapsamı dışındadır; nedeni: araç 8 yaşın üstünde"
    );
    // What nobody entered is written by hand: a signed paper has no dash.
    expect(bare).toContain("........................");
    expect(bare).not.toMatch(/, –|şasi –/);
    expect(bare).toContain("Ekspertiz raporu: araç dosyasında.");
    expect(bare).toContain("hasar bilgisi: belirtilmedi");
    const worn = g.open(g.bought({ km: 200_000 }), buyer, 200_000);
    expect(g.text(g.print("sale-protocol", worn.id).html)).toMatch(
      /araç 160\.000 kilometrenin üstünde.*Ekspertiz raporu: yok|Ekspertiz raporu: yok.*araç 160\.000 kilometrenin üstünde/
    );
    expect(
      g.refusal("outputs.render", { output: "delivery-slip", record: deal.id })
    ).toBe("WRONG_STATUS");
    expect(g.text(g.print("profit-statement", deal.id).html)).toContain(
      "Teslim edilmedi"
    );
  });

  it("waits for the renters of a vehicle that is the fleet's too", () => {
    const g = openGallery();
    g.setting("company.mersisNo", "0123456789000015");
    const buyer = g.customer("Alan Kişi");
    const man = g.customer("Ali Demir", DRIVER);
    const clio = g.vehicle(g.vehicleClass("Ekonomi"), { plate: "34 TKS 01" });
    const vehicle = g.bought({ plate: "34 TKS 01" });
    g.file(vehicle);
    const deal = g.open(vehicle, buyer, 900_000);
    const { id: contract } = g.call<{ id: string }>("rental.contract.save", {
      customer: man.id,
      isConsumer: true,
      coverKind: "kasko",
      vehicle: clio.id,
      startsAt: "2026-12-22T12:00",
      endsAt: "2026-12-26T12:00",
      kmLimitMode: "unlimited",
      total: tl(4_000),
      manualReason: "Anlaşma",
      drivers: [{ customer: man.id }],
    });
    const why = () =>
      g.answer<Refusal>("deals.deliver", {
        deal: deal.id,
        day: DAY,
        notaryOn: DAY,
      });
    expect(why()).toMatchObject({
      code: "BLOCKED",
      message: expect.stringContaining("kiralama için ayrılmış") as string,
    });
    g.call("rental.handover.out", { contract, km: 90_000, fuel: 8 });
    expect(why()).toMatchObject({
      code: "BLOCKED",
      message: "Araç kirada; önce iadesini alın.",
    });
    g.call("rental.handover.in", { contract, km: 90_100, fuel: 8 });
    const booked = g.add("rental.reservation", {
      contact_name: "Ali Demir",
      phone: "0532 111 22 33",
      vehicle_class: clio["vehicle_class"],
      vehicle: clio.id,
      pickup_at: "2026-12-28T12:00",
      return_at: "2026-12-30T12:00",
      channel: "phone",
    });
    expect(why()).toMatchObject({ code: "BLOCKED" });
    g.call("rental.reservation.cancel", {
      reservation: booked.id,
      reason: "Vazgeçti",
    });
    expect(why()).toMatchObject({ ok: true });
  });

  it("is delivered on days that can be, with the paper it was bought by", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const vehicle = g.bought({ purchase_document: null, km: 90_000 });
    g.file(vehicle);
    const deal = g.open(vehicle, buyer, 900_000);
    const code = (more: Values) =>
      g.refusal("deals.deliver", {
        deal: deal.id,
        day: DAY,
        notaryOn: DAY,
        ...more,
      });
    expect(code({ day: "2026-12-23" })).toBe("INVALID");
    expect(code({ notaryOn: "2026-12-21" })).toBe("INVALID");
    expect(code({})).toBe("BLOCKED");
    g.change("stock.vehicle", vehicle, { purchase_document: "invoice" });
    expect(code({ km: 80_000 })).toBe("INVALID");
    expect(code({ km: 190_000 })).toBe("INVALID");
    const { invoice } = g.deliver(deal);
    const linesOf = (id: unknown) =>
      g.call<{ document: { lines: { vatRate: number; vatAmount: number }[] } }>(
        "billing.invoice.detail",
        { invoice: id }
      ).document.lines;
    // Bought with VAT: the whole price is the base.
    expect(linesOf(invoice)).toMatchObject([
      { vatRate: 2_000, vatAmount: tl(150_000), specialVatBase: null },
    ]);
    // Of another dealer's special base: 1% of the whole price.
    const dealers = g.bought({ purchase_document: "dealer_margin", vin: null });
    g.file(dealers);
    expect(
      linesOf(g.deliver(g.open(dealers, buyer, 101_000)).invoice)
    ).toMatchObject([{ vatRate: 100, vatAmount: tl(1_000) }]);
    expect(
      g.answer<Refusal>("deals.deal:save", {
        vehicle: dealers.id,
        buyer: buyer.id,
        price: 1,
      }).message
    ).toBe("Bu araç artık stokta değil.");
    // Sold for less than it was bought: there is no base.
    const lost = g.bought({ km: null, vin: "NM435600006A12345" });
    g.file(lost);
    const cheap = g.open(lost, buyer, 700_000);
    const { invoice: cut } = g.deliver(cheap);
    expect(g.text(g.print("delivery-slip", cheap.id).html)).toContain(
      "günü – km'de"
    );
    expect(linesOf(cut)).toMatchObject([
      { description: expect.stringContaining("şasi NM435600006A12345") },
    ]);
    expect(linesOf(cut)).toMatchObject([{ specialVatBase: 0, vatAmount: 0 }]);
    // The vehicle came back: that sale stands.
    g.bought({ plate: vehicle["plate"] });
    expect(
      g.refusal("deals.deliver.reverse", { deal: deal.id, reason: "x" })
    ).toBe("BLOCKED");
  });

  it("waits on Bugün for its credit and its notary", () => {
    const g = openGallery();
    const buyer = g.customer("Alan Kişi");
    const seller = g.add("staff.employee", { name: "Danışman Kişi" });
    const open = (more: Values) =>
      g.open(g.bought(), buyer, 900_000, { payment_way: "credit", ...more });
    open({ notary_on: "2026-12-24", salesperson: seller.id });
    open({ notary_on: DAY });
    open({ notary_on: "2026-12-21" });
    open({ credit_status: "rejected" });
    const pending = open({});
    g.call("deals.stage", { deal: pending.id, stage: "credit_pending" });
    open({});
    expect(
      itemsOf(g, "deals")
        .map(({ text, state }) => `${state}: ${text}`)
        .sort()
    ).toEqual([
      "late: Noter günü geçti (21.12.2026)",
      "near: Noter günü 24.12.2026",
      "near: Noter günü bugün",
      "waiting: Kredisi bekleniyor",
      "waiting: Kredisi reddedildi",
    ]);
    expect(g.today().figures["openDeals"]).toBe(6);
    expect(
      g.list("deals.deal", {
        filters: { salesperson: [seller.id], buyer: [buyer.id] },
        sort: { field: "price", direction: "asc" },
      }).total
    ).toBe(1);
    // Named on a sale, a person leaves and is not removed.
    expect(g.remove("staff.employee", seller)).toBe("CONFLICT");
    expect(g.change("staff.employee", seller, { active: false })).toMatchObject(
      { active: false, left_on: DAY }
    );
    const other = g.add("staff.employee", { name: "Yeni Kişi" });
    expect(g.remove("staff.employee", other)).toBeUndefined();
  });

  it("moves with a customer two cards were made for", () => {
    const g = openGallery();
    const one = g.customer("Alan Kişi");
    const two = g.customer("Alan Kisi");
    const vehicle = g.bought();
    g.file(vehicle);
    const deal = g.open(vehicle, one, 900_000);
    g.deliver(deal);
    g.call("party.duplicates.merge", {
      keep: two.id,
      merge: one.id,
      version: g.get("party.account", two.id).version,
    });
    expect(g.get("deals.deal", deal.id)["buyer"]).toBe(two.id);
    expect(g.balance(two)).toBe(tl(900_000));
  });
});

describe("a gallery without its later modules", () => {
  it("buys and lists vehicles", () => {
    const trip = openTrip({
      program: defineTripProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) => !["staff", "wanted", "deals"].includes(module)
        ),
      }),
    });
    expect(trip.stock()["status"]).toBe("in_stock");
    expect(trip.today().figures).not.toHaveProperty("openDeals");
    expect(() => trip.refusal("deals.deal:list", {})).toThrow("Unknown");
  });
});

it("a wrong km put right goes back to the reading that was right", () => {
  const g = openGallery();
  const vehicle = g.bought({ km: 90_000 });
  g.file(vehicle);
  const card = vehicle["vehicle"] as string;
  g.call("vehicles.meter.record", { vehicle: card, km: 90_300 });
  const deal = g.open(vehicle, g.customer("Alan Kişi"), 900_000);
  expect(
    g.refusal("deals.deliver", {
      deal: deal.id,
      day: DAY,
      notaryOn: DAY,
      km: 90_000,
    })
  ).toBe("INVALID");
  g.deliver(deal, { km: 90_000, isKmSure: true });
  expect(g.get("stock.vehicle", vehicle.id)["km"]).toBe(90_000);
  // The wrong one is crossed out; the right one is not written twice.
  expect(
    g
      .call<{ rows: { km: number }[] }>("vehicles.meter.history", {
        vehicle: card,
      })
      .rows.map(({ km }) => km)
  ).toEqual([90_300, 90_000]);
});
