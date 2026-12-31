// A list opened narrowed says so, and "Süzgeci temizle" takes every filter off at once.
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

const CLEAR = { name: "Süzgeci temizle" };
/** The till narrowed to what came in. */
const openIncome = async () => {
  const trip = openTrip({ program: PROGRAM, sector: { sample: SAMPLE } });
  trip.call("sample.load");
  show(trip, { view: "till", tab: "collections" });
  await screen.findAllByRole("button", CLEAR);
  const page = within(screen.getByTestId("till"));
  return {
    /** What the list's foot counts: of the kinds named, or of all. */
    movements: (kind?: readonly string[]) =>
      `${String(
        trip.list("billing.payment", {
          filters: kind === undefined ? {} : { kind },
        }).total
      )} hareket`,
    page,
    search: page.getByRole("searchbox"),
  };
};
const press = (): void => {
  fireEvent.click(screen.getAllByRole("button", CLEAR)[0] as HTMLElement);
};

it("shows every movement again", async () => {
  const { movements, page } = await openIncome();
  await page.findByText(
    movements(["collection", "down_payment", "income", "deposit"])
  );
  press();
  await waitFor(() => expect(screen.queryByRole("button", CLEAR)).toBeNull());
  await page.findByText(movements());
});

it("clears the word with it when nothing is found", async () => {
  const { search } = await openIncome();
  fireEvent.change(search, { target: { value: "bulunmaz bir ad" } });
  await screen.findByRole("button", CLEAR);
  press();
  await waitFor(() => expect(screen.queryByRole("button", CLEAR)).toBeNull());
  expect((search as HTMLInputElement).value).toBe("");
});
