import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { DAY, openTrip, tl } from "../support/trip";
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

const box = (name: RegExp): HTMLInputElement =>
  screen.getByRole("textbox", { name });
const typeIn = (name: RegExp, value: string): void => {
  fireEvent.change(box(name), { target: { value } });
  fireEvent.blur(box(name));
};
const choose = async (name: string): Promise<void> => {
  fireEvent.click(
    await screen.findByRole("button", { name: /Diğer işlemler/ })
  );
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
/** Types into a row's cell under a heading, as a person does, and leaves it with Enter. */
const typeInCell = async (
  row: string,
  column: string,
  value: string
): Promise<HTMLElement> => {
  const line = (await screen.findByText(row)).closest("tr") as HTMLElement;
  const at = [
    ...(line.closest("table") as HTMLElement).querySelectorAll("thead th"),
  ].findIndex((heading) => heading.textContent === column);
  const place = line.children[at] as HTMLElement;
  await act(async () => {
    fireEvent.click(
      place.querySelector<HTMLElement>("[data-ui-cell-stop]") as HTMLElement
    );
    await Promise.resolve();
  });
  const field = within(place).getByRole("textbox");
  fireEvent.change(field, { target: { value } });
  await act(async () => {
    fireEvent.keyDown(field, { key: "Enter" });
    await Promise.resolve();
  });
  return place;
};

describe("Borç yaz", { timeout: 60_000 }, () => {
  it("is written on the customer's page, then corrected and deleted from the statement", async () => {
    const trip = openTrip({ program: PROGRAM });
    const { id } = trip.customer("Ayşe Kaya");
    const owed = (): number =>
      trip.call<{ balance: number }>("party.account.state", { customer: id })
        .balance;
    show(trip, { view: "customer", id, tab: "account" });
    await choose("Borç yaz");
    await screen.findByRole("dialog");
    typeIn(/^Tutar/, "750");
    typeIn(/^Açıklama/, "Kayıp anahtar");
    // The program's day in the test is not the computer's: a later one is refused.
    fireEvent.change(screen.getByLabelText(/^Tarih/), {
      target: { value: DAY },
    });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(owed()).toBe(tl(750)));

    fireEvent.click(await screen.findByText("Kayıp anahtar"));
    await screen.findByTestId("hand-debt");
    const correct = screen.getByRole<HTMLButtonElement>("button", {
      name: "Düzelt",
    });
    await waitFor(() => expect(correct.disabled).toBe(false));
    fireEvent.click(correct);
    await waitFor(() => expect(box(/^Tutar/).value).toBe("750,00"));
    typeIn(/^Tutar/, "900");
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(owed()).toBe(tl(900)));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByText("Kayıp anahtar"));
    await screen.findByTestId("hand-debt");
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(owed()).toBe(0));

    // "Geri al" of the notice: said, and the debt is drawn again on the page that is open.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
    await screen.findByText("Geri alındı.");
    await waitFor(() => expect(owed()).toBe(tl(900)));
    fireEvent.click(await screen.findByText("Kayıp anahtar"));
    const again = within(await screen.findByTestId("hand-debt"));
    await again.findByText(/900,00/);
  });
});

describe("a whole job's discount", { timeout: 60_000 }, () => {
  const reserved = () => {
    const rental = openRental({ program: PROGRAM });
    rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
    const { id } = rental.add("rental.reservation", {
      contact_name: "Veli Can",
      phone: "0532 111 22 33",
      vehicle_class: rental.economy.id,
      pickup_at: `${DAY}T10:00`,
      return_at: "2026-12-28T10:00",
      channel: "phone",
    });
    const row = () => rental.get("rental.reservation", id);
    return { ...rental, id, row, gross: row()["quoted_total"] as number };
  };

  it("is typed in the list, as an amount or a share, and is refused past the total", async () => {
    const { row, gross, ...rental } = reserved();
    show(rental, { view: "rentals", tab: "reservations" });
    await typeInCell("Veli Can", "İskonto", "%10");
    await waitFor(() =>
      expect(row()).toMatchObject({
        discount_amount: gross / 10,
        quoted_total: gross - gross / 10,
      })
    );
    await typeInCell("Veli Can", "İskonto", "9.999.999");
    await screen.findByText(/İskonto toplamı .*aşamaz/);
    expect(row()["discount_amount"]).toBe(gross / 10);
  });

  it("is given on the record's own page, with what is left said before it is saved", async () => {
    const { id, row, gross, ...rental } = reserved();
    show(rental, { view: "reservation", id });
    await choose("İskonto uygula");
    await screen.findByTestId("discount-dialog");
    fireEvent.change(box(/^İskonto/), { target: { value: "250" } });
    await screen.findByText(/^İskontodan sonra/);
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(row()["quoted_total"]).toBe(gross - tl(250)));
  });

  it("asks why a vehicle is sold under its least price", async () => {
    const g = openGallery({ program: PROGRAM });
    const vehicle = g.bought({ min_price: tl(880_000) });
    const deal = g.open(vehicle, g.customer("Alan Kişi"), 900_000);
    show(g, { view: "deal", id: deal.id });
    await choose("İskonto uygula");
    await screen.findByTestId("discount-dialog");
    fireEvent.change(box(/^İskonto/), { target: { value: "50000" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await screen.findByText(/nedenini yazın/);
    typeIn(/^Neden en düşük/, "Peşin ödedi");
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(g.get("deals.deal", deal.id)).toMatchObject({
        discount_amount: tl(50_000),
        net: tl(850_000),
      })
    );
  });
});

describe("Rezervasyon yap", { timeout: 60_000 }, () => {
  it("finds a registered customer while the name is typed, and takes them back", async () => {
    const rental = openRental({ program: PROGRAM });
    const { id } = rental.customer("Ayşe Kaya", { phone: "0532 610 44 18" });
    show(rental, { view: "rentals", tab: "reservations" });
    await choose("Rezervasyon yap");
    await screen.findByTestId("record-dialog-reservation");
    const name = within(
      screen.getByTestId("record-dialog-reservation")
    ).getByRole("combobox", { name: /^(?:Ad|Müşteri)/ });
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: "ayşe" } });
    fireEvent.click(await screen.findByRole("option", { name: /Ayşe Kaya/ }));
    const phone = screen.getByRole<HTMLInputElement>("combobox", {
      name: /^Telefon/,
    });
    await waitFor(() => expect(phone.value).toBe("0532 610 44 18"));
    fireEvent.click(screen.getByRole("combobox", { name: /Araç sınıfı/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Ekonomi/ }));
    for (const [field, value] of [
      ["pickup_at", `${DAY}T10:00`],
      ["return_at", "2026-12-28T10:00"],
    ] as const)
      fireEvent.change(screen.getByTestId(`field-${field}`), {
        target: { value },
      });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(rental.list("rental.reservation").rows).toMatchObject([
        { contact_name: "Ayşe Kaya", customer: id, phone: "+905326104418" },
      ])
    );
  });
});

describe("Araç kârlılığı", { timeout: 60_000 }, () => {
  it("is of this year until another period is chosen", async () => {
    const trip = openTrip({ program: PROGRAM });
    const { id } = trip.vehicle(trip.vehicleClass("Ekonomi"));
    const asked: unknown[] = [];
    show(trip, { view: "vehicle", id }, undefined, (channel, input) => {
      if (channel === "vehicles.profit") asked.push(input);
    });
    const card = within(await screen.findByTestId("vehicle-profit"));
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatchObject({
      from: expect.stringMatching(/-01-01$/) as string,
    });
    fireEvent.click(card.getByRole("button", { name: "Tümünü göster" }));
    await waitFor(() =>
      expect(asked.at(-1)).toEqual({ vehicle: id, from: null, to: null })
    );
  });
});
