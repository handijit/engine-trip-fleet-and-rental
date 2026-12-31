// A press on a list's first cell opens the row's record, in every list whose rows have a page.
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
import { openTrip } from "../support/trip";
import type { Trip } from "../support/trip";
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

/** Each list with the one record it shows: a whole sample would be written anew for every list. */
const LISTS: readonly (readonly [string, Route, () => Trip])[] = [
  [
    "Rezervasyonlar",
    { view: "rentals", tab: "reservations" },
    () => {
      const rental = openRental();
      rental.add("rental.reservation", {
        contact_name: "Veli Kaya",
        phone: "0532 155 00 01",
        vehicle_class: rental.economy.id,
        pickup_at: "2026-12-24T10:00",
        return_at: "2026-12-26T10:00",
      });
      return rental.trip;
    },
  ],
  [
    "Kiralamalar",
    { view: "rentals", tab: "all" },
    () => {
      const rental = openRental();
      rental.prices([[rental.economy, [1_200, 1_000, 900, 800, 700]]]);
      const renter = rental.driver("Veli Kaya");
      rental.save({
        customer: renter.id,
        drivers: [{ customer: renter.id }],
      });
      return rental.trip;
    },
  ],
  ["Araçlar", { view: "vehicles", tab: "all" }, () => openRental().trip],
  [
    "Stok araçlar",
    { view: "stock", tab: "all" },
    () => {
      const gallery = openGallery();
      gallery.bought();
      return gallery.trip;
    },
  ],
  [
    "Alım ve takas",
    { view: "appraisals", tab: "open" },
    () => {
      const gallery = openGallery();
      gallery.appraise(gallery.customer("Satan Kişi"));
      return gallery.trip;
    },
  ],
  [
    "Satışlar",
    { view: "deals", tab: "all" },
    () => {
      const gallery = openGallery();
      gallery.open(gallery.bought(), gallery.customer("Ece Kaya"), 900_000);
      return gallery.trip;
    },
  ],
  [
    "Müşteriler",
    { view: "customers", tab: "all" },
    () => {
      const trip = openTrip();
      trip.customer("Ece Kaya");
      return trip;
    },
  ],
];

it.each(LISTS)("%s: a row opens its record", async (_, route, open) => {
  show({ ...open(), program: PROGRAM }, route);
  await waitFor(() =>
    expect(document.querySelector("tbody tr td, tbody tr th")).not.toBeNull()
  );
  fireEvent.click(
    document.querySelector("tbody tr td, tbody tr th") as HTMLElement
  );
  // The list stays open in its own tab; the record is beside it.
  const strip = within(
    screen.getByRole("navigation", { name: "Açık sekmeler" })
  );
  await waitFor(() =>
    expect(strip.getAllByRole("button", { name: /kapat/ })).toHaveLength(2)
  );
});
