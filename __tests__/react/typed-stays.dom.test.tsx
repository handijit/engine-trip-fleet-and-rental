// What is typed on a form stays typed when its tab is left and comes back: the page reads again then,
// and what it read must not be written over the boxes.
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

type Start = { readonly trip: Pick<Trip, "world">; readonly route: Route };

const rental = (route: (id: string) => Route, isOut = false): Start => {
  const trip = openRental({ program: PROGRAM });
  trip.prices([[trip.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const ali = trip.driver("Ali Demir");
  const { id } = trip.save({
    customer: ali.id,
    drivers: [{ customer: ali.id }],
  });
  if (isOut) trip.sign(trip.out(id));
  return { trip, route: route(id) };
};
const gallery = (
  route: (g: ReturnType<typeof openGallery>) => Route
): Start => {
  const trip = openGallery({ program: PROGRAM });
  return { trip, route: route(trip) };
};

/** Each form that is a page or stands open on one, and a box of it. */
const FORMS: readonly (readonly [string, RegExp, () => Start])[] = [
  [
    "a new rental",
    /^(?:Müşteri|Kiracı)/,
    () => {
      const trip = openRental({ program: PROGRAM });
      return { trip, route: { view: "rental-new" } };
    },
  ],
  [
    "a rental's draft",
    /^(?:Müşteri|Kiracı)/,
    () => rental((contract) => ({ view: "rental-new", contract })),
  ],
  [
    "a delivery",
    /^(?:Kilometre|KM)/i,
    () => rental((id) => ({ view: "handover", id, kind: "out" })),
  ],
  [
    "a return",
    /^(?:Kilometre|KM)/i,
    () => rental((id) => ({ view: "handover", id, kind: "in" }), true),
  ],
  [
    "a vehicle bought",
    /^Alış fiyatı/,
    () => gallery(() => ({ view: "stock-new" })),
  ],
  [
    "a vehicle bought by its appraisal",
    /^Alış fiyatı/,
    () =>
      gallery((g) => ({
        view: "stock-new",
        appraisal: g.appraise(g.customer("Satan Kişi")).id,
      })),
  ],
  [
    "a new appraisal",
    /^(?:Kilometre|Km)/,
    () => gallery(() => ({ view: "appraisal", id: null })),
  ],
  [
    "an appraisal corrected",
    /^(?:Kilometre|Km)/,
    () =>
      gallery((g) => ({
        view: "appraisal",
        id: g.appraise(g.customer("Satan Kişi")).id,
        isEditing: true,
      })),
  ],
  [
    "a new sale",
    /^Satış fiyatı/,
    () => gallery(() => ({ view: "deals", isAdding: true })),
  ],
];

it.each(FORMS)("keeps what was typed: %s", async (_, name, open) => {
  const { trip, route } = open();
  show({ ...trip, program: PROGRAM }, route);
  const box = async (): Promise<HTMLInputElement> =>
    screen.findByRole("textbox", { name });
  const field = await box().catch(async () =>
    screen.findByRole<HTMLInputElement>("combobox", { name })
  );
  fireEvent.change(field, { target: { value: "123456" } });
  const typed = field.value;
  expect(typed).toMatch(/123/);
  const strip = screen.getByRole("navigation", { name: "Açık sekmeler" });
  const tab = within(strip)
    .getAllByRole("button")
    .find((one) => one.getAttribute("aria-current") !== null) as HTMLElement;
  const tabName = tab.textContent;
  fireEvent.click(screen.getByRole("button", { name: /^Boşta/ }));
  await screen.findByRole("heading", { name: "Araçlar" });
  fireEvent.click(within(strip).getByText(tabName));
  await waitFor(() =>
    expect(field.closest("[hidden], [style*='none']")).toBeNull()
  );
  // The answers of the page's own reading, which comes with its return, are in by now.
  await new Promise((done) => setTimeout(done, 100));
  expect(field.isConnected).toBe(true);
  expect(field.value.replaceAll(/[.,]00$|\./g, "")).toBe(
    typed.replaceAll(".", "")
  );
});
