// A choice changes and its answer comes late, or not at all: nothing of the choice before it is
// written, and what could not be read is said.
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { openGallery } from "../support/gallery";
import { gate, pick, settle } from "../support/late";
import { openRental } from "../support/rental";
import { price, tl } from "../support/trip";
import { show } from "../support/window";

// The frame around a program's screens: its updates and licence are other packages' screens.
vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => ({ status: "active" }),
}));

const RETRY = "Yeniden dene";
const READING = "Bilgiler okunuyor.";
const button = (name: string | RegExp): HTMLElement =>
  screen.getAllByRole("button", { name }).at(-1)!;
const press = async (name: string | RegExp): Promise<void> => {
  await screen.findAllByRole("button", { name });
  fireEvent.click(button(name));
  await settle();
};
const box = (name: RegExp): HTMLInputElement =>
  screen.getByRole("textbox", { name });
const type = (name: RegExp, value: string): void => {
  fireEvent.change(box(name), { target: { value } });
  fireEvent.blur(box(name));
};
/** Chooses an act of the page: its own button, or one in the menu beside it. */
const choose = async (name: string): Promise<void> => {
  await screen.findByRole("button", { name: "Diğer işlemler" });
  if (screen.queryByRole("button", { name }) !== null) return press(name);
  await press("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settle();
};
const isShut = (name: string | RegExp): boolean => {
  const found = button(name);
  return (
    found.getAttribute("aria-disabled") === "true" ||
    (found as HTMLButtonElement).disabled
  );
};
const RANGE = { startsAt: "2026-12-22T13:00", endsAt: "2026-12-25T13:00" };

/** A rental company with a cheap and a dear class, a vehicle in each. */
const twoClasses = () => {
  const rental = openRental({ program: PROGRAM });
  const dear = rental.vehicleClass("Lüks", {
    daily_km_limit: 100,
    extra_km_price: price(9),
  });
  rental.prices([
    [rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]],
    [dear, [5_000, 5_000, 5_000, 5_000, 5_000]],
  ]);
  const passat = rental.vehicle(dear, { make: "VW", model: "Passat" });
  return { ...rental, dear, passat, late: gate() };
};
/** The contract the page has just saved. */
const saved = async (rental: ReturnType<typeof twoClasses>) => {
  await waitFor(() => {
    expect(rental.list("rental.contract").total).toBe(1);
  });
  return rental.detail(rental.list("rental.contract").rows[0]!.id);
};

describe("a new rental", { timeout: 60_000 }, () => {
  afterEach(cleanup);
  const open = async (
    rental: ReturnType<typeof twoClasses>,
    route: Partial<Extract<Route, { view: "rental-new" }>> = {}
  ): Promise<void> => {
    show(
      rental,
      {
        view: "rental-new",
        start: { ...RANGE, vehicleClass: rental.economy.id },
        ...route,
      },
      rental.late.until
    );
    await screen.findByTestId("rental-new");
    await settle();
  };

  it("writes the vehicle, the km and the price of the class chosen last", async () => {
    const rental = twoClasses();
    rental.driver("Ali Demir");
    await open(rental);
    await pick(/^Kiracı/, /Ali Demir/);
    await pick(/^Araç güvencesi/, /Kasko/);
    rental.late.hold("rental.availability.check");
    rental.late.hold("rental.contract.preview");
    await pick(/^Araç sınıfı/, /Lüks/);
    // The class before it is not saved in its name.
    expect(isShut("Sözleşmeyi kaydet")).toBe(true);
    screen.getAllByText(READING);
    expect(
      screen.getByRole("combobox", { name: /^Araç$|^Araç zorunlu|^Araç \*/ })
        .textContent
    ).not.toContain("Clio");
    fireEvent.click(button("Sözleşmeyi kaydet"));
    await settle();
    expect(rental.list("rental.contract").total).toBe(0);
    await rental.late.release("rental.contract.preview");
    await rental.late.release("rental.availability.check");
    await press("Sözleşmeyi kaydet");
    const { lines, total } = await saved(rental);
    expect(lines[0]?.vehicle).toBe(rental.passat.id);
    expect(total).toBe(tl(15_000));
  });

  it("says no days and no total before a class is chosen", async () => {
    const rental = twoClasses();
    await open(rental, { start: RANGE });
    expect(screen.queryByText(/ gün · /)).toBeNull();
    await pick(/^Araç sınıfı/, /Lüks/);
    await screen.findByText(/^3 gün · .*15\.000,00/);
  });

  it("says a price that could not be read, and reads it again", async () => {
    const rental = twoClasses();
    rental.driver("Ali Demir");
    rental.late.fail("rental.contract.preview");
    await open(rental);
    await pick(/^Kiracı/, /Ali Demir/);
    await pick(/^Araç güvencesi/, /Kasko/);
    expect(isShut("Sözleşmeyi kaydet")).toBe(true);
    rental.late.mend("rental.contract.preview");
    await press(RETRY);
    await press("Sözleşmeyi kaydet");
    expect((await saved(rental)).total).toBe(tl(3_000));
  });

  it("takes the renter before from the drivers with the renter", async () => {
    const rental = twoClasses();
    rental.driver("Ali Demir");
    const other = rental.driver("Veli Can");
    await open(rental);
    await pick(/^Kiracı/, /Ali Demir/);
    await pick(/^Kiracı/, /Veli Can/);
    await pick(/^Araç güvencesi/, /Kasko/);
    await press("Sözleşmeyi kaydet");
    const { drivers } = await saved(rental);
    expect(drivers.map(({ customer }) => customer)).toEqual([other.id]);
  });

  it("does not write one driver with another's identity", async () => {
    const rental = twoClasses();
    rental.driver("Ali Demir");
    const other = rental.driver("Veli Can", { id_no: "11111111110" });
    await open(rental);
    await pick(/^Kiracı/, /Ali Demir/);
    rental.late.fail("party.account:get", (id) => id === other.id);
    await pick(/^Ad soyad/, /Veli Can/);
    expect(screen.queryByText(/10000000146/)).toBeNull();
    expect(
      screen.getByRole<HTMLInputElement>("combobox", { name: /^Ad soyad/ })
        .value
    ).not.toContain("Veli Can");
    rental.late.mend("party.account:get");
    await pick(/^Ad soyad/, /Veli Can/);
    screen.getByText(/Kimlik 11111111110/);
  });
});

describe("a rental and its dialogs", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("waits for the price of the end typed last before it extends", async () => {
    const rental = twoClasses();
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
      endsAt: "2026-12-25T12:00",
    });
    rental.sign(rental.out(id));
    show(rental, { view: "rental", id }, rental.late.until);
    await choose("Uzat");
    rental.late.hold("rental.contract.extendPreview");
    rental.late.hold("rental.extend.preview");
    rental.late.hold("rental.contract.preview");
    fireEvent.change(screen.getByLabelText(/^Yeni dönüş/), {
      target: { value: "2026-12-28T12:00" },
    });
    await settle();
    expect(isShut("Uzat")).toBe(true);
  });

  it("does not offer cash to a consumer when the reservation's terms are unread", async () => {
    const rental = twoClasses();
    const man = rental.driver("Ali Demir");
    const { id } = rental.add("rental.reservation", {
      customer: man.id,
      contact_name: "Ali Demir",
      phone: "0532 155 00 01",
      vehicle_class: rental.economy.id,
      pickup_at: "2026-12-24T10:00",
      return_at: "2026-12-26T10:00",
    });
    rental.late.fail("rental.reservation.ending");
    show(rental, { view: "reservation", id }, rental.late.until);
    await screen.findByRole("button", { name: RETRY });
    expect(screen.queryByRole("button", { name: "Tahsil et" })).toBeNull();
    rental.late.mend("rental.reservation.ending");
    await press(RETRY);
    await screen.findAllByText("Ali Demir");
  });
});

describe("money and prices", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("asks the debt of the customer chosen last, never the one before's", async () => {
    const rental = twoClasses();
    rental.customer("Ali Demir", { opening_balance: tl(750) });
    const other = rental.customer("Veli Can", { opening_balance: tl(90) });
    show(rental, { view: "till", isAdding: true }, rental.late.until);
    await pick(/^Müşteri/, /Ali Demir/);
    expect(box(/^Tutar/).value).toBe("750,00");
    rental.late.fail("party.account.state");
    await pick(/^Müşteri/, /Veli Can/);
    expect(box(/^Tutar/).value).toBe("");
    expect(isShut("Tahsil et")).toBe(true);
    rental.late.mend("party.account.state");
    await press(RETRY);
    expect(box(/^Tutar/).value).toBe("90,00");
    await press("Tahsil et");
    await waitFor(() => {
      expect(rental.balance(other)).toBe(0);
    });
  });

  it("says an account that could not be read, instead of a debt of nothing", async () => {
    const rental = twoClasses();
    const { id } = rental.customer("Ali Demir", { opening_balance: tl(750) });
    show(rental, { view: "customer", id }, rental.late.until);
    await screen.findByRole("button", { name: "Tahsil et" });
    rental.late.fail("party.account.state");
    await press("Tahsil et");
    within(await screen.findByTestId("unread-dialog")).getByRole("button", {
      name: RETRY,
    });
    rental.late.mend("party.account.state");
    await press(RETRY);
    await waitFor(() => {
      expect(box(/^Tutar/).value).toBe("750,00");
    });
  });

  it("raises only by the list it shows", async () => {
    const rental = twoClasses();
    show(rental, { view: "prices" }, rental.late.until);
    await press("Toplu değiştir");
    type(/^Oran/, "10");
    await settle();
    expect(isShut("Taslağa yaz")).toBe(false);
    rental.late.hold("rates.tariff.raisePreview");
    type(/^Oran/, "50");
    await settle();
    expect(isShut("Taslağa yaz")).toBe(true);
    await rental.late.release("rates.tariff.raisePreview");
    expect(isShut("Taslağa yaz")).toBe(false);
  });

  it("does not write an expense without its VAT when the rate is unread", async () => {
    const rental = twoClasses();
    let isBroken = false;
    rental.late.fail(
      "core.settings.get",
      (input) => isBroken && JSON.stringify(input).toLowerCase().includes("vat")
    );
    show(
      rental,
      { view: "vehicle", id: rental.clio.id, tab: "expenses" },
      rental.late.until
    );
    await screen.findByTestId("expenses");
    await settle();
    isBroken = true;
    await press("Masraf ekle");
    type(/^Tutar/, "1000");
    expect(isShut("Kaydet")).toBe(true);
    expect(box(/^KDV/).value).toBe("");
    isBroken = false;
    await press(RETRY);
    expect(box(/^KDV/).value).toBe("200,00");
  });

  it("does not say an expense was added when it was refused", async () => {
    const rental = twoClasses();
    show(
      rental,
      { view: "vehicle", id: rental.clio.id, tab: "expenses" },
      rental.late.until
    );
    await screen.findByTestId("expenses");
    await press("Masraf ekle");
    await screen.findByRole("dialog");
    await settle();
    type(/^Tutar/, "1000");
    // Its kind is not chosen.
    await press("Kaydet");
    await settle();
    expect(screen.queryByText("Masraf eklendi.")).toBeNull();
    within(screen.getByRole("dialog")).getByText("Bu alanı doldurun.");
    expect(rental.list("vehicles.expense").total).toBe(0);
  });

  it("waits for the intervals of Kurallar before a plan is written", async () => {
    const rental = twoClasses();
    rental.setting("upkeep.intervalKm", 20_000);
    let isBroken = false;
    rental.late.fail(
      "core.settings.get",
      (input) => isBroken && JSON.stringify(input).includes("upkeep.interval")
    );
    show(
      rental,
      { view: "vehicle", id: rental.clio.id, tab: "upkeep" },
      rental.late.until
    );
    await screen.findByRole("button", { name: "Plan ekle" });
    isBroken = true;
    await press("Plan ekle");
    expect(isShut("Kaydet")).toBe(true);
    expect(box(/^Kaç km'de bir/).value).toBe("");
    isBroken = false;
    await press(RETRY);
    expect(box(/^Kaç km'de bir/).value).toMatch(/^20\.?000$/);
  });
});

describe("the gallery", { timeout: 60_000 }, () => {
  afterEach(cleanup);
  const twoCars = () => {
    const gallery = openGallery({ program: PROGRAM });
    const egea = gallery.bought({ list_price: tl(900_000) });
    const corsa = gallery.bought({
      make: "Opel",
      model: "Corsa",
      list_price: tl(700_000),
    });
    return { ...gallery, corsa, egea, late: gate() };
  };

  it("brings the list price of the vehicle chosen last to a sale", async () => {
    const gallery = twoCars();
    show(gallery, { view: "stock-vehicle", id: gallery.egea.id });
    await choose("Satış aç");
    const asked = (): HTMLInputElement =>
      screen.getByTestId("field-price") as HTMLInputElement;
    expect(asked().value).toBe("900.000,00");
    await pick(/^Stok araç/, /Corsa/);
    expect(asked().value).toBe("700.000,00");
    screen.getByRole("heading", { name: /^Satış aç .*Corsa/ });
    // Typed over, it is the seller's own.
    fireEvent.change(asked(), { target: { value: "650000" } });
    fireEvent.blur(asked());
    await pick(/^Stok araç/, /Egea/);
    expect(asked().value).toBe("650.000,00");
  });

  it("asks the value of another trade-in again", async () => {
    const gallery = twoCars();
    const buyer = gallery.customer("Alan Kişi");
    const first = gallery.appraise(buyer, { purpose: "tradein" });
    gallery.appraise(buyer, {
      purpose: "tradein",
      make: "Ford",
      model: "Focus",
      plate: "34 TKS 02",
    });
    const deal = gallery.open(gallery.egea, buyer, 900_000, {
      tradein: first.id,
      tradein_value: tl(280_000),
    });
    show(gallery, { view: "deal", id: deal.id });
    await choose("Düzenle");
    const worth = (): HTMLInputElement =>
      screen.getByTestId("field-tradein_value") as HTMLInputElement;
    expect(worth().value).toBe("280.000,00");
    await pick(/^Takas/, /TKS 02/);
    expect(worth().value).toBe("");
    await pick(/^Takas/, /TKS 01/);
    expect(worth().value).toBe("280.000,00");
  });

  it("says a sketch that could not be read, and draws it when asked again", async () => {
    const gallery = twoCars();
    let isBroken = true;
    show(
      gallery,
      { view: "stock-vehicle", id: gallery.egea.id, tab: "damage" },
      (channel) =>
        isBroken && channel.includes("damage")
          ? Promise.reject(new Error("the disk is gone"))
          : undefined
    );
    await screen.findByTestId("damage");
    await screen.findByRole("button", { name: RETRY });
    isBroken = false;
    await press(RETRY);
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});

describe("pages that say what they could not read", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("does not say nothing waits when Bugün could not be read", async () => {
    const rental = twoClasses();
    rental.late.fail("dashboard.today");
    show(rental, { view: "today" }, rental.late.until);
    await screen.findByRole("button", { name: RETRY });
    rental.late.mend("dashboard.today");
    await press(RETRY);
    await screen.findByRole("region", { name: "Bekleyenler" });
  });

  it.each([
    ["the calendar", { view: "calendar" }],
    ["the price list", { view: "prices" }],
  ] as const)("reads the classes of %s again", async (_, route) => {
    const rental = twoClasses();
    rental.late.fail("rates.vehicle-class:list");
    show(rental, route, rental.late.until);
    await screen.findByRole("button", { name: RETRY });
    rental.late.mend("rates.vehicle-class:list");
    await press(RETRY);
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });

  it("does not draw settings it could not read as empty ones", async () => {
    const rental = twoClasses();
    rental.late.fail("core.settings.get");
    show(rental, { view: "vehicles", tab: "rules" }, rental.late.until);
    await screen.findAllByRole("button", { name: RETRY });
  });
});

describe("what a page asks again", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("opens no form over what a customer was called before the last save", async () => {
    const rental = twoClasses();
    const { id } = rental.customer("Ali Demir");
    show(rental, { view: "customer", id }, rental.late.until);
    await choose("Düzenle");
    const name = (): HTMLInputElement => screen.getByTestId("field-name");
    fireEvent.change(name(), { target: { value: "Ali Demirci" } });
    rental.late.hold("party.account:get");
    await press("Kaydet");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await choose("Düzenle");
    expect(screen.queryByRole("dialog")).toBeNull();
    await rental.late.release("party.account:get");
    await screen.findByRole("dialog");
    expect(name().value).toBe("Ali Demirci");
  });

  it("shows an appraisal as it was just saved", async () => {
    const gallery = openGallery({ program: PROGRAM });
    const { id } = gallery.appraise(gallery.customer("Satan Kişi"));
    show(gallery, { view: "appraisal", id });
    await choose("Düzenle");
    await screen.findByTestId("appraisal-form");
    type(/^Verilen değer/, "310000");
    await press("Kaydet");
    await screen.findByRole("button", { name: "Stoğa al" });
    await settle();
    expect(screen.getAllByText(/310\.000,00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/300\.000,00/)).toBeNull();
  });

  it("copies a listing as it is written now", async () => {
    const gallery = openGallery({ program: PROGRAM });
    const car = gallery.bought({ listing_text: "Eski ilan" });
    const copied: string[] = [];
    vi.stubGlobal("navigator", {
      ...window.navigator,
      userAgent: window.navigator.userAgent,
      clipboard: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    show(gallery, { view: "stock-vehicle", id: car.id });
    await screen.findByRole("button", { name: "Diğer işlemler" });
    gallery.change("stock.vehicle", car, { listing_text: "Yeni ilan" });
    await choose("İlan metnini kopyala");
    expect(copied).toEqual(["Yeni ilan"]);
  });

  it("does not carry a km said to be right to another vehicle", async () => {
    const rental = twoClasses();
    for (const model of ["Megane", "Fluence"])
      rental.vehicle(rental.economy, { model, km: 50_000 });
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
    });
    rental.sign(rental.out(id));
    show(rental, { view: "rental", id });
    await choose("Araç değiştir");
    type(/^Neden/, "Arıza");
    const [from, to] = screen
      .getAllByRole("textbox", { name: /^Km/ })
      .slice(-2) as [HTMLInputElement, HTMLInputElement];
    fireEvent.change(from, { target: { value: "40100" } });
    await pick(/^Araç(?! bundan| sınıfı)/, /Megane/);
    for (const full of screen.getAllByRole("radio", { name: "Dolu" }))
      fireEvent.click(full);
    fireEvent.change(to, { target: { value: "900000" } });
    await press("Değiştir");
    const sure = (): HTMLInputElement =>
      screen.getByRole("checkbox", { name: /^Km doğru/ });
    fireEvent.click(sure());
    expect(sure().checked).toBe(true);
    await pick(/^Araç(?! bundan| sınıfı)/, /Fluence/);
    expect(to.value).toBe("50.000");
    expect(screen.queryByText(/çok hızlı artmış/)).toBeNull();
    fireEvent.change(to, { target: { value: "900000" } });
    await press("Değiştir");
    expect(sure().checked).toBe(false);
  });

  it("writes to a customer only when their card was read, and says when it was not", async () => {
    const gallery = openGallery({ program: PROGRAM });
    const customer = gallery.customer("Arayan Kişi");
    gallery.add("wanted.wanted", { customer: customer.id, make: "Fiat" });
    const car = gallery.bought();
    const late = gate();
    late.fail("party.account:get", (id) => id === customer.id);
    show(
      gallery,
      { view: "stock-vehicle", id: car.id, tab: "interests" },
      late.until
    );
    await press(/^(Haber ver|Yeniden yaz)$/);
    await screen.findByTestId("unread-dialog");
    late.mend("party.account:get");
    await press(RETRY);
    await waitFor(() => {
      expect(screen.queryByTestId("unread-dialog")).toBeNull();
    });
    await screen.findByRole("dialog");
  });
});

describe("tolls and fines", { timeout: 60_000 }, () => {
  afterEach(cleanup);
  const onRoad = () => {
    const rental = twoClasses();
    const man = rental.driver("Ali Demir");
    const { id } = rental.save({
      customer: man.id,
      drivers: [{ customer: man.id }],
    });
    rental.sign(rental.out(id));
    const { plate } = rental.get("vehicles.vehicle", rental.clio.id);
    const headers = [
      "Plaka",
      "Tarih",
      "Giriş İstasyonu",
      "Çıkış İstasyonu",
      "Geçiş Ücreti",
    ];
    const pass = (hour: number) => [
      plate as string,
      `23.12.2026 ${String(hour)}:15:00`,
      "Kurtköy",
      "Gebze",
      "12,50",
    ];
    return { ...rental, headers, pass };
  };

  it("does not take a new file by the count of the one before", async () => {
    const { headers, late, pass, world } = onRoad();
    let hours = [10];
    show(
      {
        world,
        sheets: () => ({
          fileName: `${String(hours.length)}.xlsx`,
          error: null,
          sheets: [{ name: "1", rows: [headers, ...hours.map(pass)] }],
        }),
      },
      { view: "charges-import" },
      late.until
    );
    await press("Dosya seç");
    await screen.findByRole("button", { name: "1 kaydı al" });
    await press("Geri");
    await press("Geri");
    hours = [11, 12];
    late.fail("charges.import.preview", (input) =>
      Boolean((input as { rows: unknown[] }).rows.length > 1)
    );
    await press("Başka dosya seç");
    // The second file could not be read: neither the first one's count nor a save.
    expect(screen.queryByRole("button", { name: "1 kaydı al" })).toBeNull();
    late.mend("charges.import.preview");
    await press(RETRY);
    await press("2 kaydı al");
    await waitFor(() => {
      expect(
        world.call<{ total: number }>("charges.chargeback:list", {}).total
      ).toBe(2);
    });
  });

  it.each([
    [
      { fileName: null, sheets: [], error: "Bu dosya açılamadı." },
      "Bu dosya açılamadı.",
    ],
    [
      { fileName: "1.xlsx", sheets: [{ name: "1", rows: [] }], error: null },
      "Dosyada satır yok.",
    ],
  ])("says why a file cannot be used", async (sheet, why) => {
    const { late, world } = onRoad();
    show(
      { world, sheets: () => sheet },
      { view: "charges-import" },
      late.until
    );
    await press("Dosya seç");
    await screen.findByText(why);
  });

  it("says a charge or its renter that could not be read", async () => {
    const { call, headers, late, list, pass, world } = onRoad();
    call("charges.import", { file: "toll", headers, rows: [pass(10)] });
    const [{ id } = { id: "" }] = list("charges.chargeback").rows;
    late.fail("charges.chargeback:get");
    show({ world }, { view: "charges", charge: id }, late.until);
    await screen.findByTestId("unread-dialog");
    late.mend("charges.chargeback:get");
    await press(RETRY);
    await waitFor(() => {
      expect(screen.queryByTestId("unread-dialog")).toBeNull();
    });
    late.fail("rental.contract.detail");
    await press("Mesaj yaz");
    await screen.findByTestId("unread-dialog");
  });
});
