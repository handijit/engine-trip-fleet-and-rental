// Every page with filter tabs opens on its first one, whatever is in the others; a tab chosen, a
// window closed and a search stay with the page's own tab over the screen.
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
import { MENU } from "../../lib/react/menu";
import type { Route } from "../../lib/react/routes";
import { openGallery } from "../support/gallery";
import { openRental } from "../support/rental";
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

/** The menu's pages with filter tabs: a page that gains or loses them is put here by hand. */
const TABBED = [
  "appraisals",
  "charges",
  "customers",
  "deals",
  "prices",
  "rentals",
  "staff",
  "stock",
  "till",
  "vehicles",
  "wanted",
];
const pages = PROGRAM.menu.map((id) => [id, MENU[id].route] as const);
const isChosen = (tab: Element | undefined): boolean =>
  tab?.getAttribute("aria-selected") === "true";

it("knows every page of the menu that has tabs", () => {
  const views = pages.map(([, { view }]) => view);
  expect(TABBED.filter((view) => !views.includes(view as never))).toEqual([]);
});

it.each(pages)("%s opens on its first tab", async (_, route) => {
  const { bought, customer, ...gallery } = openGallery();
  bought();
  customer("Ortak Kişi", { kind: "partner" });
  show({ ...gallery, program: PROGRAM }, route);
  await waitFor(() =>
    expect(document.querySelector("h1, .hd-calendar-board")).not.toBeNull()
  );
  if (!TABBED.includes(route.view)) {
    expect(screen.queryAllByRole("tab")).toEqual([]);
    return;
  }
  // Its counts are read: none of them moves the page to another tab.
  await waitFor(() => expect(screen.queryByText("Yükleniyor")).toBeNull());
  const [first, ...others] = await screen.findAllByRole("tab");
  expect(isChosen(first)).toBe(true);
  expect(others.filter(isChosen)).toEqual([]);
});

it("a page left for another comes back as it was left", async () => {
  const rental = openRental();
  rental.customer("Demir Ltd.", { kind: "company" });
  rental.customer("Kaya Ltd.", { kind: "company" });
  show({ ...rental, program: PROGRAM }, { view: "customers" } as Route);
  fireEvent.click(await screen.findByRole("tab", { name: /^Kurumsal/ }));
  await screen.findByText("Kaya Ltd.");
  const search = screen.getByRole("searchbox", { name: /Ad, telefon/ });
  fireEvent.change(search, { target: { value: "Demir" } });
  await waitFor(() => expect(screen.queryByText("Kaya Ltd.")).toBeNull());
  fireEvent.click(await screen.findByText("Demir Ltd."));
  await screen.findByRole("heading", { name: "Demir Ltd." });
  fireEvent.click(screen.getByRole("button", { name: "Geri" }));
  const back = await screen.findByRole("searchbox", { name: /Ad, telefon/ });
  expect(back).toHaveProperty("value", "Demir");
  expect(isChosen(screen.getByRole("tab", { name: /^Kurumsal/ }))).toBe(true);
});

it("a window the route opened is closed for good, and its page is still a list", async () => {
  const gallery = openGallery();
  show(gallery, { view: "customers", isAdding: true } as Route);
  const dialog = await screen.findByTestId("record-dialog-customer");
  fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
  await waitFor(() =>
    expect(screen.queryByTestId("record-dialog-customer")).toBeNull()
  );
  expect(screen.getByTestId("customers")).toBeTruthy();
});
