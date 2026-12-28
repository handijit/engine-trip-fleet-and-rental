import { describe, expect, it } from "vitest";

import { attach, DAY, insert, openTrip, tl } from "../support/trip";
import type { Row, Trip, Values } from "../support/trip";

const STOCK = "stock.vehicle";
const EXPENSE = "vehicles.expense";

const spend = (trip: Trip, stock: Row, lira: number): Row =>
  trip.add(EXPENSE, {
    vehicle: stock["vehicle"],
    expense_kind: "paint",
    spent_on: DAY,
    amount: tl(lira),
  });
const summary = (trip: Trip, stock: Row) =>
  trip.call<Record<string, unknown>>("stock.summary", { vehicle: stock.id });
/** A file kept beside a stock vehicle, as main's attachment service writes it. */
const keep = (trip: Trip, stock: Row, category: string): void => {
  insert(trip, "attachment_document", {
    entity_type: "trip.stock_vehicle",
    entity_id: stock.id,
    title: category,
    category,
    file_name: "a.pdf",
  });
};
const fieldsOf = (trip: Trip, values: Values): string[] =>
  trip
    .answer<{ fields?: { field: string }[] }>(`${STOCK}:save`, values)
    .fields?.map(({ field }) => field) ?? [];

describe("a stock vehicle", () => {
  it("costs its price and its expenses, and counts its days", () => {
    const trip = openTrip();
    const seller = trip.customer("Satan Kişi");
    const egea = trip.stock({
      plate: "34 abc 123",
      model_year: 2021,
      km: 60_000,
      acquired_on: "2026-12-01",
      seller: seller.id,
      purchase_document: "notary",
      list_price: tl(600_000),
      min_price: tl(560_000),
      location: "Açık alan",
    });
    expect(egea).toMatchObject({
      plate: "34 ABC 123",
      title: "Fiat Egea 2021",
      status: "in_stock",
      stock_days: 22,
      is_aging: false,
      km_at_intake: 60_000,
      shares: [],
    });
    expect(trip.balance(seller)).toBe(-tl(500_000));
    const paint = spend(trip, egea, 10_000);
    spend(trip, egea, 5_000);
    expect(summary(trip, egea)).toEqual({
      cost: tl(515_000),
      tiedCapital: tl(515_000),
      profitAtList: tl(85_000),
      profitAtMin: tl(45_000),
      expenses: tl(15_000),
      days: 22,
      isAging: false,
      missingFile: ["Ruhsat", "Ekspertiz raporu", "Fotoğraf"],
      shares: [],
    });
    trip.call("vehicles.expense.reverse", { expense: paint.id });
    expect(trip.get(STOCK, egea.id)["cost"]).toBe(tl(505_000));
    trip.change(STOCK, egea, { purchase_price: tl(490_000), color: "Mavi" });
    expect(trip.balance(seller)).toBe(-tl(490_000));
    // What is owed changes with the price, the day and the plate, and only then.
    const postings = (): number =>
      (
        trip.read("SELECT COUNT(*) AS n FROM party_movement") as [{ n: number }]
      )[0].n;
    const posted = postings();
    trip.change(STOCK, egea, { color: "Siyah" });
    expect(postings()).toBe(posted);
    trip.change(STOCK, egea, { acquired_on: "2026-12-02" });
    trip.change(STOCK, egea, { plate: "34 ABC 124" });
    expect(postings()).toBe(posted + 4);
    expect(trip.balance(seller)).toBe(-tl(490_000));
    trip.change(STOCK, egea, { seller: null });
    expect(trip.balance(seller)).toBe(0);
    // It is the stock's until it is given a class: the fleet's list does not have it.
    expect(trip.list("vehicles.vehicle").total).toBe(0);
    expect(trip.refusal("stock.summary", { vehicle: "yok" })).toBe("NOT_FOUND");
  });

  it("wants a paper's file, a report's number and day", () => {
    const trip = openTrip();
    const egea = trip.add(STOCK, {
      plate: "34 ABC 123",
      make: "Fiat",
      model: "Egea",
      model_year: 2022,
      ownership: "own",
      acquired_on: "2026-12-01",
      purchase_price: tl(500_000),
    });
    const missing = () => summary(trip, egea)["missingFile"];
    const bare = { file_name: "" };
    attach(trip, "trip.stock_vehicle", egea.id, "Ruhsat", bare);
    attach(trip, "trip.stock_vehicle", egea.id, "Fotoğraf", bare);
    attach(trip, "trip.stock_vehicle", egea.id, "Ekspertiz raporu", {
      ...bare,
      number: "EKS-1",
      issued_on: "2026-12-20",
    });
    expect(missing()).toEqual(["Ruhsat", "Fotoğraf"]);
    attach(trip, "trip.stock_vehicle", egea.id, "Ruhsat");
    expect(missing()).toEqual(["Fotoğraf"]);
  });

  it("asks for what its ownership needs", () => {
    const trip = openTrip();
    const partner = trip.customer("Ortak", { kind: "partner" });
    const base = {
      plate: "34 ABC 123",
      make: "Fiat",
      model: "Egea",
      acquired_on: DAY,
    };
    expect(fieldsOf(trip, base)).toEqual(["purchase_price"]);
    expect(fieldsOf(trip, { ...base, ownership: "consignment" })).toEqual([
      "consignor",
      "consignor_price",
    ]);
    const shared = { ...base, ownership: "partnership", purchase_price: 1 };
    expect(fieldsOf(trip, shared)).toEqual(["shares"]);
    expect(
      fieldsOf(trip, {
        ...shared,
        shares: [
          { partner: partner.id, share: 9_000 },
          { partner: partner.id, share: 1_000 },
        ],
      })
    ).toEqual(["shares", "shares"]);
    expect(
      fieldsOf(trip, {
        ...base,
        purchase_price: 1,
        list_price: 5,
        min_price: 6,
      })
    ).toEqual(["min_price"]);
  });

  it("splits a partnership whole, the gallery's share what the partners leave", () => {
    const trip = openTrip();
    const [ali, veli] = ["Ali", "Veli"].map((name) =>
      trip.customer(name, { kind: "partner" })
    ) as [Row, Row];
    const shares = (): unknown[] =>
      trip.read(
        "SELECT share_pct AS share FROM trip_stock_share WHERE deleted_at IS NULL ORDER BY share_pct"
      );
    const car = trip.stock({
      ownership: "partnership",
      shares: [
        { partner: ali.id, share: 2_500, invested: tl(100_000) },
        { partner: veli.id, share: 3_000 },
      ],
    });
    expect(shares()).toEqual([
      { share: 2_500 },
      { share: 3_000 },
      { share: 4_500 },
    ]);
    expect(summary(trip, car)).toMatchObject({
      shares: [
        { customer: ali.id, name: "Ali", share: 2_500 },
        { customer: veli.id, name: "Veli", share: 3_000 },
        { customer: null, name: null, share: 4_500 },
      ],
    });
    // The gallery's own account is nobody's customer card, and there is one of it.
    trip.stock({
      ownership: "partnership",
      shares: [{ partner: ali.id, share: 5_000 }],
    });
    expect(trip.list("party.account").total).toBe(2);
    expect(
      trip.read("SELECT COUNT(DISTINCT account_id) AS n FROM trip_stock_share")
    ).toEqual([{ n: 3 }]);
    trip.change(STOCK, car, {
      shares: [{ partner: veli.id, share: 1_000 }],
    });
    expect(trip.get(STOCK, car.id)["shares"]).toEqual([
      { partner: veli.id, share: 1_000, invested: 0 },
    ]);
    trip.change(STOCK, car, { ownership: "own" });
    expect(trip.get(STOCK, car.id)["shares"]).toEqual([]);
  });

  it("goes back to its owner, and comes in again on the card it had", () => {
    const trip = openTrip();
    const owner = trip.customer("Araç Sahibi", { kind: "owner" });
    const consigned = {
      plate: "34 ABC 123",
      ownership: "consignment",
      purchase_price: null,
      consignor: owner.id,
      consignor_price: tl(400_000),
      km: 90_000,
      color: "Gri",
    };
    const car = trip.stock(consigned);
    spend(trip, car, 1_000);
    expect(summary(trip, car)).toMatchObject({
      cost: tl(401_000),
      tiedCapital: tl(1_000),
      profitAtList: null,
    });
    expect(
      trip.refusal(`${STOCK}:save`, {
        plate: "34ABC123",
        make: "Fiat",
        model: "Egea",
        acquired_on: DAY,
        purchase_price: 1,
      })
    ).toBe("CONFLICT");
    const back = (day: string, vehicle = car) =>
      trip.refusal("stock.returnToOwner", { vehicle: vehicle.id, day });
    trip.days(10);
    expect(back("2026-12-21")).toBe("INVALID");
    expect(back("2027-02-01")).toBe("INVALID");
    const { data } = trip.engine();
    data.db.exec("UPDATE trip_stock_vehicle SET status = 'reserved'");
    expect(back("2026-12-30")).toBe("BLOCKED");
    expect(trip.remove(STOCK, car)).toBe("WRONG_STATUS");
    data.db.exec("UPDATE trip_stock_vehicle SET status = 'in_stock'");
    expect(back("2026-12-30")).toBeUndefined();
    expect(back("2026-12-30")).toBe("WRONG_STATUS");
    expect(back("2026-12-30", trip.stock())).toBe("WRONG_STATUS");
    trip.days(30);
    expect(trip.get(STOCK, car.id)).toMatchObject({
      status: "returned_to_owner",
      stock_days: 9,
    });
    expect(summary(trip, car)["missingFile"]).toEqual([]);
    expect(
      trip.refusal(`${STOCK}:save`, {
        id: car.id,
        version: trip.get(STOCK, car.id).version,
        color: "Mavi",
      })
    ).toBe("WRONG_STATUS");
    // Bought this time: the card is the vehicle's own, the expenses begin anew.
    const again = trip.stock({ plate: "34 ABC 123" });
    expect(again).toMatchObject({
      vehicle: car["vehicle"],
      color: "Gri",
      km: 90_000,
      cost: tl(500_000),
    });
    spend(trip, again, 2_000);
    expect(trip.get(STOCK, again.id)["cost"]).toBe(tl(502_000));
    expect(trip.get(STOCK, car.id)["cost"]).toBe(tl(401_000));
    expect(trip.remove(STOCK, again)).toBe("CONFLICT");
  });

  it("goes with its debt and its card when it was written by mistake", () => {
    const trip = openTrip();
    const seller = trip.customer("Satan");
    const count = (): unknown =>
      trip.read<{ n: number }>(
        "SELECT COUNT(*) AS n FROM trip_vehicle WHERE deleted_at IS NULL"
      )[0]?.n;
    const car = trip.stock({ seller: seller.id });
    expect(trip.remove(STOCK, car)).toBeUndefined();
    expect(trip.balance(seller)).toBe(0);
    expect(count()).toBe(0);
    // A rental's vehicle put on sale stays the fleet's when the sale is given up.
    const economy = trip.vehicleClass("Ekonomi");
    const clio = trip.vehicle(economy, { plate: "34 KIR 10" });
    const sale = trip.stock({
      plate: "34 KIR 10",
      make: "Renault",
      model: "Clio",
    });
    expect(sale["vehicle"]).toBe(clio.id);
    expect(trip.list("vehicles.vehicle").total).toBe(1);
    expect(trip.remove(STOCK, sale)).toBeUndefined();
    expect(count()).toBe(1);
    // One with an earlier card keeps its vehicle.
    const first = trip.stock({
      plate: "34 ESK 10",
      ownership: "consignment",
      purchase_price: null,
      consignor: seller.id,
      consignor_price: 1,
    });
    trip.call("stock.returnToOwner", { vehicle: first.id, day: DAY });
    expect(
      trip.remove(STOCK, trip.stock({ plate: "34 ESK 10" }))
    ).toBeUndefined();
    expect(count()).toBe(2);
  });

  it("says on Bugün and in the list which ones stay too long or lack a paper", () => {
    const trip = openTrip();
    const old = trip.stock({ plate: "34 AB 100", acquired_on: "2026-09-01" });
    const fresh = trip.stock({ plate: "34 AB 200", list_price: 5 });
    for (const category of ["Ruhsat", "Ekspertiz raporu", "Fotoğraf"])
      keep(trip, fresh, category);
    keep(trip, old, "Ruhsat");
    const plates = (filters: object, sort = "plate") =>
      trip
        .list(STOCK, { filters, sort: { field: sort, direction: "asc" } })
        .rows.map((row) => row["plate"]);
    expect(plates({ aging: true })).toEqual(["34 AB 100"]);
    expect(plates({ aging: false })).toEqual(["34 AB 200"]);
    expect(plates({ "file-missing": true })).toEqual(["34 AB 100"]);
    expect(plates({ "file-missing": false })).toEqual(["34 AB 200"]);
    expect(
      plates({ status: ["in_stock"], ownership: ["own"] }, "stock_days")
    ).toEqual(["34 AB 200", "34 AB 100"]);
    const { figures, items } = trip.today();
    expect(figures).toMatchObject({ inStock: 2, aging: 1 });
    expect(items).toEqual([
      expect.objectContaining({
        group: "stock-file",
        title: "34 AB 100 · Fiat Egea",
        text: "Belgesi eksik: Ekspertiz raporu, Fotoğraf",
      }),
    ]);
  });
});

describe("the listing", () => {
  it("is filled from the card, with only what is known", () => {
    const trip = openTrip({ company: "Kaya Oto" });
    trip.setting(
      "stock.listingText",
      "{marka} {model}\n{km} · {yakıt} · {vites}\nBoya: {boya}\nFiyat: {fiyat}\n{firma} · {telefon}"
    );
    const car = trip.stock({
      km: 61_500,
      fuel: "diesel",
      list_price: tl(612_500),
    });
    const text = (vehicle: Row) =>
      trip.call<{ text: string }>("stock.listing.text", {
        vehicle: vehicle.id,
      }).text;
    expect(text(car)).toBe(
      "Fiat Egea\n61.500 · Dizel\nFiyat: 612.500,00 TL\nKaya Oto"
    );
    trip.call("vehicles.damage.mark", {
      vehicle: car["vehicle"],
      marks: [
        { partCode: "hood", kind: "painted" },
        { partCode: "roof", kind: "original" },
        { partCode: "trunk_lid", kind: "dented", size: "small" },
      ],
    });
    expect(text(car)).toContain("\nBoya: Motor kaputu: Boyalı\n");
    expect(text(car)).not.toMatch(/Tavan|Bagaj/);
    expect(text(trip.stock())).toBe("Fiat Egea\nKaya Oto");
    expect(text(trip.stock({ list_price: 60_050_050 }))).toContain(
      "Fiyat: 600.500,50 TL"
    );
  });

  it("goes out as a file for the listing sites", () => {
    const trip = openTrip();
    const file = (format?: string) =>
      trip.call<{ fileName: string; text: string }>("stock.feed.export", {
        format,
      });
    expect(trip.refusal("stock.feed.export", {})).toBe("NOT_FOUND");
    trip.stock({
      plate: "34 AB 100",
      list_price: 60_050_050,
      fuel: "petrol",
      transmission: "automatic",
      listing_text: 'Az kullanılmış; "temiz" <ilk el> & bakımlı',
      listing_no: "=1+1",
    });
    trip.stock({ plate: "34 AB 200" });
    const csv = file();
    expect(csv.fileName).toBe("stok-listesi-2026-12-22.csv");
    expect(csv.text.split("\r\n")[1]).toBe(
      '34 AB 100;Fiat;Egea;;;;Benzin;Otomatik;;600500.5;\'=1+1;"Az kullanılmış; ""temiz"" <ilk el> & bakımlı"'
    );
    expect(file("xml").text).toContain(
      '<ilanMetni>Az kullanılmış; "temiz" &lt;ilk el&gt; &amp; bakımlı</ilanMetni>'
    );
  });
});

describe("who asked about a vehicle", () => {
  it("is a customer or a name with a phone, the last first", () => {
    const trip = openTrip();
    const car = trip.stock();
    const veli = trip.customer("Veli Can");
    const ask = (more: object) =>
      trip.refusal("stock.interest.add", {
        vehicle: car.id,
        source: "phone",
        ...more,
      });
    expect(ask({ customer: veli.id, note: "Takas soruyor" })).toBeUndefined();
    trip.days(1);
    expect(ask({ name: "Ali", phone: "0532 111 22 33" })).toBeUndefined();
    expect(ask({ name: "Yalnız ad", source: "listing" })).toBeUndefined();
    expect(ask({})).toBe("INVALID");
    expect(ask({ phone: "12" })).toBe("INVALID");
    expect(ask({ customer: "yok" })).toBe("NOT_FOUND");
    const list = () =>
      trip.call<Row[]>("stock.interest.list", { vehicle: car.id });
    expect(
      list().map((row) => [row["name"], row["phone"], row["customer"]])
    ).toEqual(
      expect.arrayContaining([
        ["Yalnız ad", "", null],
        ["Ali", "+905321112233", null],
        ["Veli Can", veli["phone"], veli.id],
      ])
    );
    expect(list()[2]).toMatchObject({ note: "Takas soruyor", source: "phone" });
    const [name, , card] = list();
    const change = (more: object) =>
      trip.refusal("stock.interest.change", { interest: name?.id, ...more });
    expect(change({ phone: "12" })).toBe("INVALID");
    expect(change({ name: "" })).toBe("INVALID");
    expect(change({ customer: "yok" })).toBe("NOT_FOUND");
    expect(change({ interest: "yok" })).toBe("NOT_FOUND");
    expect(change({ phone: "0532 444 55 66", note: "Akşam" })).toBeUndefined();
    expect(list()[0]).toMatchObject({
      name: "Yalnız ad",
      phone: "+905324445566",
      note: "Akşam",
      source: "listing",
    });
    expect(change({ phone: "", source: "phone" })).toBeUndefined();
    expect(list()[0]).toMatchObject({ phone: "", source: "phone" });
    expect(change({ customer: veli.id })).toBeUndefined();
    expect(list()[0]).toMatchObject({ customer: veli.id, name: "Veli Can" });
    // A customer's phone is their card's.
    expect(change({ phone: "0532 000 00 00" })).toBeUndefined();
    expect(list()[0]).toMatchObject({ phone: veli["phone"] });
    trip.remove("party.account", veli);
    expect(list()[2]).toMatchObject({ customer: null });
    // The card is gone: who asked is written here again.
    trip.call("stock.interest.change", { interest: card?.id, name: "Veli" });
    expect(list()[2]).toMatchObject({ customer: null, name: "Veli" });
  });
});
