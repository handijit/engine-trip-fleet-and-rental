// A long name or description leaves the amounts of a till's row in sight.
import { cleanup, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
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

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/** The long words of a row give way to its amounts: they take a second line, in this many columns. */
const givesWay = async (words: string, columns: number): Promise<void> => {
  const [found] = await screen.findAllByText((_, element) =>
    element?.tagName === "TR" ? element.textContent.includes(words) : false
  );
  const cells = [...(found as HTMLTableRowElement).cells];
  const last = cells.findLastIndex(({ className }) =>
    className.includes("cell--money")
  );
  const long = cells
    .slice(0, last)
    .filter(({ textContent }) => textContent.length > 40);
  expect(long).toHaveLength(columns);
  for (const { className } of long)
    expect(className).toContain("cell--wrapped");
  expect(found?.textContent).toContain("1.234.567,89");
};

it("the payments of the till", async () => {
  const trip = openTrip({ program: PROGRAM });
  const payer = trip.customer(NAME, { opening_balance: AMOUNT });
  trip.call("billing.collect", {
    customer: payer.id,
    amount: AMOUNT,
    method: "cash",
  });
  show(trip, { view: "till" });
  await givesWay(NAME, 1);
});
