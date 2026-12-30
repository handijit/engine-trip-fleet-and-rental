// A column is named the same on the screen and in the list's Excel file: both say the record's name.
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { cleanup, screen } from "@testing-library/react";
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

it.each([
  ["contract", { view: "rentals", tab: "all" }],
  ["reservation", { view: "rentals", tab: "reservations" }],
  ["chargeback", { view: "charges", tab: "all" }],
  ["payment", { view: "till", tab: "till" }],
  ["deposit", { view: "till", tab: "deposits" }],
  ["wanted", { view: "wanted", tab: "open" }],
  ["appraisal", { view: "appraisals", tab: "open" }],
  ["deal", { view: "deals", tab: "all" }],
  ["vehicle", { view: "vehicles", tab: "all" }],
  ["stock_vehicle", { view: "stock", tab: "all" }],
] as [string, Route][])(
  "%s's columns are the record's, by name and in order",
  { timeout: 60_000 },
  async (id, route) => {
    const trip = openTrip({ program: PROGRAM, sector: { sample: SAMPLE } });
    trip.call("sample.load");
    show(trip, route);
    const headings = (await screen.findAllByRole("columnheader")).map(
      ({ textContent }) => textContent
    );
    const record = ALL_RECORDS.find((each) => each.id === id);
    expect(headings).toEqual(
      record?.list.columns.map(({ field }) => {
        const label = record.fields[field]?.label;
        return label === undefined ? label : PROGRAM.text(label);
      })
    );
  }
);
