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
import { SAMPLE } from "../../host/sample";
import type { Route } from "../../lib/react/routes";
import { openTrip } from "../support/trip";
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

const LISTS: readonly (readonly [string, Route])[] = [
  ["Rezervasyonlar", { view: "rentals", tab: "reservations" }],
  ["Kiralamalar", { view: "rentals", tab: "all" }],
  ["Araçlar", { view: "vehicles", tab: "all" }],
  ["Stok araçlar", { view: "stock", tab: "all" }],
  ["Alım ve takas", { view: "appraisals", tab: "open" }],
  ["Satışlar", { view: "deals", tab: "all" }],
  ["Müşteriler", { view: "customers", tab: "all" }],
];

it.each(LISTS)("%s: a row opens its record", async (_, route) => {
  const trip = openTrip({ sector: { sample: SAMPLE } });
  trip.call("sample.load");
  show({ ...trip, program: PROGRAM }, route);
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
