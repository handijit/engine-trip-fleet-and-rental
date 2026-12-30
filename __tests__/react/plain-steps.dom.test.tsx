import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, attach, openTrip, tl } from "../support/trip";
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

afterEach(cleanup);

const press = async (name: RegExp | string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name }));
};
const submit = (dialog: HTMLElement): void => {
  fireEvent.submit(dialog.querySelector("form") as HTMLFormElement);
};

it("a list opened without a tab stands on its first tab, empty or not", async () => {
  const rental = openRental();
  rental.customer("Demir Ltd.", { kind: "company" });
  show({ ...rental, program: PROGRAM }, { view: "customers" } as Route);
  // The other tab says that it has one; it is not opened by itself.
  const company = await screen.findByRole("tab", { name: /^Kurumsal.*1/ });
  const [first] = screen.getAllByRole("tab");
  expect(first?.getAttribute("aria-selected")).toBe("true");
  expect(await screen.findByText(/^Bu sekmede .* yok\.$/)).toBeTruthy();
  fireEvent.click(company);
  expect(await screen.findByText("Demir Ltd.")).toBeTruthy();
});

it("the first vehicle gets its class on the spot", async () => {
  const trip = openTrip();
  show({ ...trip, program: PROGRAM }, { view: "vehicles" } as Route);
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "Yeni araç" }))[0] as Element
  );
  await press("Hazır sınıfları ekle");
  await waitFor(() =>
    expect(trip.list("rates.vehicle-class").total).toBeGreaterThan(3)
  );
  await press("Yeni araç sınıfı");
  const dialog = await screen.findByTestId("record-dialog-vehicle_class");
  // The browser stops the submit of a form that stands in another.
  expect(
    dialog.querySelector("form")?.parentElement?.closest("form")
  ).toBeNull();
});

it("a vehicle is given without its deposit once the box is marked", async () => {
  const rental = openRental({ classMore: { deposit_amount: tl(3_000) } });
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = rental.driver("Ali Demir").id;
  const { id } = rental.save({ customer: ali, drivers: [{ customer: ali }] });
  show({ ...rental, program: PROGRAM }, {
    view: "handover",
    id,
    kind: "out",
  } as Route);
  fireEvent.click(await screen.findByRole("radio", { name: "Dolu" }));
  await press("Teslim et");
  expect(
    await screen.findByText(
      "Teminat alınmadı. Yine de teslim ediyorsanız işaretleyin."
    )
  ).toBeTruthy();
  expect(rental.detail(id).status).toBe("draft");
  fireEvent.click(screen.getByRole("checkbox", { name: /^Teminat alınmadı/ }));
  await press("Teslim et");
  await waitFor(() => expect(rental.detail(id).lines[0]?.out).not.toBeNull());
});

it("the return says that km over the limit is free on this contract", async () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = rental.driver("Ali Demir").id;
  const { id } = rental.save({
    customer: ali,
    drivers: [{ customer: ali }],
    extraKmPrice: null,
  });
  rental.sign(rental.out(id));
  rental.go("2026-12-24T12:00");
  rental.sign(rental.back(id, { km: 42_000 }));
  show({ ...rental, program: PROGRAM }, { view: "return", id } as Route);
  expect((await screen.findAllByText(/aşan km/i)).length).toBeGreaterThan(0);
  expect((await screen.findAllByText(/gün erken/)).length).toBeGreaterThan(0);
});

it("a price list with 0 TL in it is asked about before it is in force", async () => {
  const rental = openRental();
  rental.call("rates.tariff.save", {
    effectiveFrom: DAY,
    version: null,
    lines: [
      {
        classId: rental.economy.id,
        season: null,
        prices: [0, tl(900), tl(800), tl(700), tl(600)],
        weekend: null,
      },
    ],
  });
  show({ ...rental, program: PROGRAM }, { view: "prices" } as Route);
  await press("Yürürlüğe koy");
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toContain("Ekonomi");
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Yine de yürürlüğe koy" })
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("a sale is delivered from its own dialog, with what is missing said in it", async () => {
  const gallery = openGallery();
  const vehicle = gallery.bought({ purchase_document: null });
  attach(gallery.trip, "trip.stock_vehicle", vehicle.id, "Ekspertiz raporu", {
    issued_on: DAY,
    number: "EKS-7",
  });
  const deal = gallery.open(vehicle, gallery.customer("Alan Kişi"), 700_000);
  show(gallery, { view: "deal", id: deal.id } as Route);
  expect((await screen.findAllByText(/maliyet/i)).length).toBeGreaterThan(0);
  await press("Diğer işlemler");
  const inMenu = screen.queryByRole("menuitem", { name: "Teslim et" });
  if (inMenu === null) {
    fireEvent.keyDown(document.body, { key: "Escape" });
    await press("Teslim et");
  } else fireEvent.click(inMenu);
  const dialog = await screen.findByTestId("deliver-dialog");
  const skip = await within(dialog).findByRole("checkbox", {
    name: /eksik, yine de teslim et$/,
  });
  submit(dialog);
  expect(
    await within(dialog).findByText("Aracı hangi belgeyle aldığınızı seçin.")
  ).toBeTruthy();
  expect(gallery.get("deals.deal", deal.id)["stage"]).toBe("deposit");
  expect(skip).toHaveProperty("checked", false);
});

it("a phone already on a card is said before the new card is saved, and that card is taken", async () => {
  const gallery = openGallery();
  gallery.bought();
  gallery.customer("Ali Kara", { phone: "0532 111 22 33" });
  show(gallery, { view: "deals" } as Route);
  await press("Satış aç");
  await press("Yeni müşteri");
  const dialog = await screen.findByTestId("record-dialog-customer");
  fireEvent.change(within(dialog).getByTestId("field-phone"), {
    target: { value: "05321112233" },
  });
  fireEvent.click(
    await within(dialog).findByRole("button", {
      name: "Ali Kara kaydını kullan",
    })
  );
  await waitFor(() =>
    expect(screen.queryByTestId("record-dialog-customer")).toBeNull()
  );
  expect(
    screen.getByRole<HTMLInputElement>("combobox", { name: /Alıcı/ }).value
  ).toContain("Ali Kara");
  expect(gallery.list("party.account").total).toBe(1);
});

it("a vehicle taken in part payment is written from inside the sale", async () => {
  const gallery = openGallery();
  const vehicle = gallery.bought();
  const buyer = gallery.customer("Ali Kara");
  const deal = gallery.open(vehicle, buyer, 900_000);
  show(gallery, { view: "deal", id: deal.id } as Route);
  await press("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: /düzenle/i }));
  await press("Takas aracı ekle");
  const dialog = await screen.findByTestId("tradein-dialog");
  expect(
    dialog.querySelector("form")?.parentElement?.closest("form")
  ).toBeNull();
  const write = (name: string, value: string): void => {
    const box = within(dialog).getByTestId(`field-${name}`);
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
  };
  write("plate", "34 TKS 09");
  write("make", "Renault");
  write("model", "Clio");
  write("offered_price", "300000");
  submit(dialog);
  await waitFor(() =>
    expect(screen.queryByTestId("tradein-dialog")).toBeNull()
  );
  expect(gallery.list("stock.appraisal").rows).toMatchObject([
    { customer: buyer.id, purpose: "tradein", offered_price: tl(300_000) },
  ]);
  expect(
    screen.getByRole<HTMLInputElement>("combobox", { name: /Takas/ }).value
  ).toContain("34 TKS 09");
});

it("nothing asks for a reason it does not need", async () => {
  const gallery = openGallery();
  const wanted = gallery.add("wanted.wanted", {
    customer: gallery.customer("Arayan Kişi").id,
    make: "Fiat",
  });
  gallery.call("wanted.close", { wanted: wanted.id });
  const rental = openRental();
  rental.call("upkeep.send", { vehicle: rental.clio.id });
  expect(rental.get("vehicles.vehicle", rental.clio.id)["status"]).toBe(
    "maintenance"
  );
  await Promise.resolve();
});

/** What waits in a closed section is not seen by who fills in the form. */
const inClosed = (label: string): boolean =>
  screen.getByLabelText(new RegExp(`^${label}`)).closest("details") !== null;

it("a handover shows its moment, filled in with now, and writes the one it shows", async () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = rental.driver("Ali Demir").id;
  const { id } = rental.save({ customer: ali, drivers: [{ customer: ali }] });
  const page = { view: "handover", id, kind: "out" } as Route;
  show({ ...rental, program: PROGRAM }, page);
  const box = await screen.findByLabelText<HTMLInputElement>(/^Teslim zamanı/);
  expect(inClosed("Teslim zamanı")).toBe(false);
  const shown = box.value;
  expect(shown).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  fireEvent.change(box, { target: { value: "" } });
  fireEvent.click(screen.getByRole("radio", { name: "Dolu" }));
  await press("Teslim et");
  expect(await screen.findByText("Teslim zamanını yazın.")).toBeTruthy();
  fireEvent.change(box, { target: { value: shown } });
  await press("Teslim et");
  await waitFor(() =>
    expect(rental.detail(id).lines[0]?.out).toMatchObject({ at: shown })
  );
});

it("a vehicle bought shows the day it was bought", async () => {
  show({ ...openGallery(), program: PROGRAM }, { view: "stock-new" } as Route);
  const day = await screen.findByLabelText<HTMLInputElement>(/^Alış günü/);
  expect(inClosed("Alış günü")).toBe(false);
  expect(day.value).not.toBe("");
});
