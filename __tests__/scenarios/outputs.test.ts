import { describe, expect, it } from "vitest";

import { DAY, openTrip, tl } from "../support/trip";
import type { Trip } from "../support/trip";

const company = (trip: Trip): void => {
  trip.setting("company.licenceNo", "3400123");
};
/** A report's rows as its page shows them. */
const report = (
  trip: Trip,
  id: string,
  filters: Record<string, unknown> = {}
): Record<string, unknown>[] =>
  trip
    .call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      { id, request: { filters } }
    )
    .rows.map(({ values }) => values);

describe("the printed outputs", () => {
  it("prints a vehicle's card with its damage", () => {
    const trip = openTrip();
    const economy = trip.vehicleClass("Ekonomi");
    const clio = trip.vehicle(economy, {
      plate: "34 ABC 123",
      model_year: 2022,
      fuel: "petrol",
      transmission: "manual",
      km: 12_500,
      inspection_on: "2027-03-01",
      body: "hatchback",
    });
    const { html, title } = trip.print("vehicle-card", clio.id);
    expect(title).toBe("Araç kartı 34 ABC 123");
    const text = trip.text(html);
    for (const part of [
      "Renault Clio",
      "Benzin, Manuel",
      "12.500 km",
      "Ekonomi",
      "01.03.2027",
      "Kayıtlı hasar, boya ya da değişen parça yok.",
    ])
      expect(text).toContain(part);
    trip.call("vehicles.damage.mark", {
      vehicle: clio.id,
      marks: [
        { partCode: "hood", kind: "dented", size: "small", note: "Dolu" },
      ],
    });
    expect(trip.text(trip.print("vehicle-card", clio.id).html)).toContain(
      "Motor kaputu"
    );
    // A vehicle of the stock has no class.
    const car = trip.stock();
    expect(
      trip.refusal("outputs.render", {
        output: "vehicle-card",
        record: car.id,
      })
    ).toBe("NOT_FOUND");
  });

  it("prints a plate's label for either list, on the size asked", () => {
    const trip = openTrip();
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"));
    expect(trip.print("plate-label", clio.id, "40x30").widthMm).toBe(40);
    expect(trip.print("plate-label", trip.stock().id)).toMatchObject({
      widthMm: 60,
      title: expect.stringMatching(/^Plaka etiketi 34 KRL/) as string,
    });
    expect(
      trip.refusal("outputs.render", { output: "plate-label", record: "yok" })
    ).toBe("NOT_FOUND");
  });

  it("prints the introduction card with what the regulation asks", () => {
    const trip = openTrip({ company: "Kaya Oto" });
    company(trip);
    const car = trip.stock({
      plate: "34 ABC 123",
      vin: "VF1RJA00066123456",
      model_year: 2021,
      trim_level: "Easy",
      equipment: "Klima",
      fuel: "diesel",
      km: 60_000,
      damage_record: "4.500 TL",
    });
    const ask = { output: "price-card", record: car.id };
    expect(trip.refusal("outputs.render", ask)).toBe("INVALID");
    trip.change("stock.vehicle", car, { list_price: tl(600_000) });
    const { html } = trip.print("price-card", car.id);
    const text = trip.text(html);
    for (const part of [
      "Fiat Egea Easy",
      "Klima",
      "123456",
      "Dizel",
      "60.000 km",
      "Hasar kaydı 4.500 TL",
      "Rehin ya da haciz Belirtilmedi",
      "600.000 TL",
      "Yetki belgesi no 3400123",
    ])
      expect(text).toContain(part);
    expect(text).not.toContain("VF1RJA");
  });

  it("prints a consigned vehicle's slip twice, final once it has left", () => {
    const trip = openTrip();
    company(trip);
    const owner = trip.customer("Araç Sahibi", {
      kind: "owner",
      tax_number: "10000000146",
      address: "Bahar Sok. 3",
      city: "İstanbul",
    });
    const car = trip.stock({
      ownership: "consignment",
      purchase_price: null,
      consignor: owner.id,
      consignor_price: tl(400_000),
      consigned_until: "2027-03-22",
    });
    const { html } = trip.print("consignment-slip", car.id);
    const text = trip.text(html);
    for (const part of [
      "Araç sahibinin nüshası",
      "İşletmenin nüshası",
      "10000000146",
      "Bahar Sok. 3, İstanbul",
      "400.000 TL",
      "Satış bedelinin sahibine ödenecek tutarı aşan kısmı",
      "aracılık ücreti bu tutardan düşülmez",
      // What nobody entered is written by hand: a signed paper has no dash.
      "Şasi no ........................",
      "22.03.2027",
      "mülkiyeti sahibinde kalır",
    ])
      expect(text).toContain(part);
    trip.call("stock.returnToOwner", { vehicle: car.id, day: DAY });
    trip.call("outputs.keep", {
      items: [{ output: "consignment-slip", record: car.id }],
    });
    trip.change("party.account", owner, {
      name: "Başka Ad",
      id_kind: "tckn",
      id_no: "10000000146",
    });
    expect(trip.text(trip.print("consignment-slip", car.id).html)).toContain(
      "Araç Sahibi"
    );
    expect(
      trip.refusal("outputs.render", {
        output: "consignment-slip",
        record: trip.stock().id,
      })
    ).toBe("WRONG_STATUS");
  });

  it("prints an account's statement, and writes it to Excel", () => {
    const trip = openTrip();
    const veli = trip.customer("Veli Can", { opening_balance: tl(1_000) });
    trip.stock({ plate: "34 ABC 123", seller: veli.id });
    const text = trip.text(trip.print("account-statement", veli.id).html);
    expect(text).toContain("Veli Can");
    expect(text).toContain("Araç alışı 34 ABC 123");
    // What the company owes is no payment: its column says so, on paper and in Excel.
    expect(text).toContain("Alacak toplamı");
    expect(text).not.toContain("Ödenen");
    const file = trip.call<{
      tables: { columns: { header: string }[]; rows: unknown[][] }[];
    }>("outputs.excel", {
      output: "account-statement",
      record: veli.id,
      params: { from: "2026-01-01", to: "2026-12-31" },
    });
    expect(file.tables[0]?.rows.length).toBeGreaterThan(1);
    expect(file.tables[0]?.columns.map(({ header }) => header)).toEqual([
      "Tarih",
      "Belge",
      "Borç",
      "Alacak",
      "Bakiye",
    ]);
  });
});

describe("the reports", () => {
  it("say which papers end, what was spent and what the stock holds", () => {
    const trip = openTrip();
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"), {
      plate: "34 AB 100",
      inspection_on: "2027-01-01",
      casco_on: "2026-12-20",
    });
    const wrong = trip.add("vehicles.expense", {
      vehicle: clio.id,
      expense_kind: "fuel",
      spent_on: DAY,
      amount: tl(1),
    });
    trip.call("vehicles.expense.reverse", { expense: wrong.id });
    trip.add("vehicles.expense", {
      vehicle: clio.id,
      expense_kind: "tyre",
      spent_on: DAY,
      amount: tl(4_000),
      vat_amount: tl(800),
    });
    trip.stock({
      plate: "34 AB 200",
      acquired_on: "2026-12-01",
      list_price: tl(560_000),
    });
    trip.customer("Veli Can", { opening_balance: tl(500) });
    expect(
      trip
        .call<{ module: string }[]>("dashboard.report.list")
        .map((group) => group.module)
    ).toEqual([
      "rental",
      "deals",
      "stock",
      "vehicles",
      "charges",
      "wanted",
      "billing",
      "party",
    ]);
    expect(
      report(trip, "vehicle-documents").map((row) => [
        row["plate"],
        row["document"],
        row["days_left"],
      ])
    ).toEqual([
      ["34 AB 100", "Kasko", -2],
      ["34 AB 100", "Muayene", 10],
    ]);
    expect(report(trip, "vehicle-expenses")).toEqual([
      expect.objectContaining({
        plate: "34 AB 100",
        expense_kind: "Lastik",
        total: tl(4_800),
      }),
    ]);
    expect(report(trip, "stock")).toEqual([
      expect.objectContaining({
        plate: "34 AB 200",
        status: "Satışta",
        ownership: "Kendi",
        stock_days: 22,
        cost: tl(500_000),
        profit: tl(60_000),
      }),
    ]);
    expect(report(trip, "debtors", { as_of: DAY })).toHaveLength(1);
  });
});

describe("the search in the top bar", () => {
  it("finds a vehicle, one for sale and a customer", () => {
    const trip = openTrip();
    expect(trip.call("shell.firstRun")).toMatchObject({ due: true });
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"), {
      plate: "34 ABC 100",
    });
    const egea = trip.stock({ plate: "34 ABC 200" });
    const veli = trip.customer("Abc Lojistik", { kind: "company" });
    expect(trip.call("shell.search", { text: "abc" })).toEqual([
      expect.objectContaining({
        kind: "vehicle",
        id: clio.id,
        title: "34 ABC 100",
        subtitle: "Renault Clio · Müsait",
      }),
      expect.objectContaining({
        kind: "stock_vehicle",
        id: egea.id,
        subtitle: "Fiat Egea · Satışta",
      }),
      expect.objectContaining({ kind: "customer", id: veli.id }),
    ]);
    expect(trip.call("shell.firstRun")).toMatchObject({ due: false });
  });
});

describe("the settings", () => {
  it("keep to their rules", () => {
    const trip = openTrip();
    const save = (key: string, value: unknown) =>
      trip.refusal("core.settings.save", { key, value });
    const season = (name: string, from: string, to: string) => ({
      code: name,
      name,
      from,
      to,
    });
    expect(save("rental.graceMinutes", 30)).toBe("INVALID");
    expect(save("rental.graceMinutes", 99_999)).toBe("INVALID");
    expect(save("rental.graceMinutes", 60)).toBeUndefined();
    expect(save("stock.listingText", "{fiat}")).toBe("INVALID");
    expect(save("stock.listingText", " ")).toBe("INVALID");
    expect(save("stock.listingText", "{marka}")).toBeUndefined();
    const fields = (...seasons: object[]) =>
      trip
        .answer<{ fields: { field: string }[] }>("core.settings.save", {
          key: "rates.seasons",
          value: seasons,
        })
        .fields.map(({ field }) => field);
    const summer = season("Yaz", "06-01", "08-31");
    expect(
      fields(summer, { ...season("", "09-01", "09-30"), code: "x" })
    ).toEqual(["value.1.name"]);
    expect(fields(summer, season("Bahar", "05-01", "06-15"))).toEqual([
      "value.1.from",
    ]);
    expect(
      save("rates.seasons", [season("Yaz", "06-01", "08-31")])
    ).toBeUndefined();
    expect(
      trip.refusal("core.settings.save", {
        key: "messaging.text.deneme",
        value: "",
      })
    ).toBe("INVALID");
  });
});
