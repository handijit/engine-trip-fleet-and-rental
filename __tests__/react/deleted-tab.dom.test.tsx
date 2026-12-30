// A tab keeps its page behind the others: a deleted record leaves none, its list takes the place.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { Route } from "../../lib/react/routes";
import { openTrip } from "../support/trip";
import type { Row, Trip } from "../support/trip";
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

const DELETED: readonly (readonly [
  string,
  (trip: Trip) => { route: Route; name: string },
])[] = [
  [
    "Müşteriler",
    (trip) => {
      const row: Row = trip.customer("Silinecek Kişi");
      return {
        route: { view: "customer", id: row.id },
        name: "Silinecek Kişi",
      };
    },
  ],
  [
    "Araçlar",
    (trip) => {
      const row = trip.vehicle(trip.vehicleClass("Silinecek"), {
        plate: "34 SLN 001",
      });
      return { route: { view: "vehicle", id: row.id }, name: "34 SLN 001" };
    },
  ],
  [
    "Stok araçlar",
    (trip) => {
      const row = trip.stock({ plate: "34 SLN 002" });
      return {
        route: { view: "stock-vehicle", id: row.id },
        name: "34 SLN 002",
      };
    },
  ],
];

it.each(DELETED)(
  "leaves no tab of a deleted record behind: %s",
  async (list, make) => {
    const trip = openTrip();
    const { route, name } = make(trip);
    show(trip, route);
    await screen.findByRole("heading", { name: new RegExp(name) });
    fireEvent.click(screen.getByRole("button", { name: /Diğer işlemler/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Sil",
      })
    );
    await screen.findByRole("heading", { name: list });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      within(
        screen.getByRole("navigation", { name: "Açık sekmeler" })
      ).queryByRole("button", { name: new RegExp(name) })
    ).toBeNull();
  },
  60_000
);
