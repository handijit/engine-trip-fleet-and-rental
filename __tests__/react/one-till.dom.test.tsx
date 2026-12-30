import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";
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

describe("Kasa", { timeout: 60_000 }, () => {
  /** A till with one that paid and one that was paid. */
  const till = () => {
    const trip = openTrip({ program: PROGRAM });
    const payer = trip.customer("Ödeyen Kişi", { opening_balance: tl(500) });
    const seller = trip.customer("Satan Kişi");
    trip.stock({ seller: seller.id, purchase_price: tl(300) });
    trip.call("billing.collect", {
      customer: payer.id,
      amount: tl(500),
      method: "cash",
    });
    trip.call("billing.pay", {
      customer: seller.id,
      amount: tl(300),
      method: "cash",
    });
    return trip;
  };
  const shown = (name: string): boolean => screen.queryByText(name) !== null;

  it("is one list, narrowed to what came in or went out", async () => {
    show(till(), { view: "till" });
    await screen.findByText("Ödeyen Kişi");
    expect(shown("Satan Kişi")).toBe(true);
    fireEvent.click(screen.getByText("Giren"));
    await waitFor(() => expect(shown("Satan Kişi")).toBe(false));
    expect(shown("Ödeyen Kişi")).toBe(true);
    fireEvent.click(screen.getByText("Çıkan"));
    await waitFor(() => expect(shown("Ödeyen Kişi")).toBe(false));
    expect(shown("Satan Kişi")).toBe(true);
    fireEvent.click(screen.getByText("Hepsi"));
    await screen.findByText("Ödeyen Kişi");
  });

  it.each([
    ["collections", "Ödeyen Kişi", "Satan Kişi"],
    ["payments", "Satan Kişi", "Ödeyen Kişi"],
  ] as const)(
    "is where a link to the old %s lands",
    async (tab, there, gone) => {
      show(till(), { view: "till", tab } as Route);
      await screen.findByText(there);
      expect(shown(gone)).toBe(false);
      expect(
        screen.getByRole("tab", { name: /^Kasa/ }).getAttribute("aria-selected")
      ).toBe("true");
      expect(screen.getByRole("button", { name: "Gün sonu" })).toBeTruthy();
    }
  );
});

describe("Kalanı taksitle", { timeout: 60_000 }, () => {
  it("comes with its parts filled, and lists them on the sale's page", async () => {
    const g = openGallery({ program: PROGRAM });
    const vehicle = g.bought();
    const deal = g.open(vehicle, g.customer("Alan Kişi"), 900_000);
    show(g, { view: "deal", id: deal.id, tab: "account" });
    await screen.findByTestId("deal-money");
    fireEvent.click(screen.getByRole("button", { name: /Diğer işlemler/ }));
    fireEvent.click(await screen.findByText("Kalanı taksitle"));
    await screen.findByTestId("installments-dialog");
    expect(box(/^1\. taksit tutarı/).value).toBe("300.000,00");
    fireEvent.change(box(/^Taksit sayısı/), { target: { value: "4" } });
    fireEvent.blur(box(/^Taksit sayısı/));
    await waitFor(() => {
      expect(box(/^4\. taksit tutarı/).value).toBe("225.000,00");
    });
    fireEvent.change(box(/^4\. taksit tutarı/), {
      target: { value: "200000" },
    });
    await screen.findByText(/25\.000,00.*teslim günü ödenir/);
    fireEvent.click(screen.getByRole("button", { name: "Taksitleri kaydet" }));
    const table = await screen.findByRole("table", { name: "Taksitler" });
    expect(within(table).getAllByText(/225\.000,00/).length).toBeGreaterThan(0);
    expect(
      g.call<{ installments: unknown[] }>("deals.detail", { deal: deal.id })
        .installments
    ).toHaveLength(4);
  });
});

describe("an action of a customer's page", { timeout: 60_000 }, () => {
  it("reserves for the customer it is opened from", async () => {
    const rental = openRental({ program: PROGRAM });
    const man = rental.customer("Ayşe Kaya", { phone: "0532 610 44 18" });
    show(rental, { view: "customer", id: man.id });
    fireEvent.click(
      await screen.findByRole("button", { name: /Diğer işlemler/ })
    );
    fireEvent.click(await screen.findByText("Rezervasyon yap"));
    await waitFor(() => {
      expect(
        within(
          screen.getByTestId("field-contact_name")
        ).getByRole<HTMLInputElement>("combobox").value
      ).toBe("Ayşe Kaya");
    });
    expect(
      within(screen.getByTestId("field-phone")).getByRole<HTMLInputElement>(
        "combobox"
      ).value
    ).toContain("610 44 18");
  });
});

describe("a rental with a discount", { timeout: 60_000 }, () => {
  it("says the price, the discount and what is owed apart", async () => {
    const rental = openRental({ program: PROGRAM });
    const { id } = rental.save({
      isConsumer: false,
      customer: rental.customer("Ali Demir").id,
      drivers: [{ customer: rental.driver("Can Demir").id }],
      total: tl(4_000),
      discount: { rate: 1_000 },
    });
    show(rental, { view: "rental", id });
    await screen.findByText("İskonto (%10)");
    expect(screen.getByText("Ara toplam")).toBeTruthy();
    expect(screen.getAllByText(/3\.600,00/).length).toBeGreaterThan(0);
  });
});
