// Pressing the tab already on view leaves nothing: what is half written is not asked about.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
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

/** The question that stands; one that is closed waits in the page unseen. */
const asked = (): boolean =>
  [...document.querySelectorAll("dialog[open]")].some((dialog) =>
    dialog.textContent.includes("Yazdıklarınız kaydedilmedi")
  );
/** Presses a tab of the page and waits until a question would stand. */
const press = async (name: RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole("tab", { name }));
  await new Promise((resolve) => setTimeout(resolve, 300));
};

it("keeps a half-written price list", async () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_450, 1_300, 1_200, 1_100, 950]]]);
  show({ ...rental, program: PROGRAM }, { view: "prices" });
  await screen.findByText("1.450,00 TL");
  fireEvent.change(screen.getByLabelText(/Geçerli olduğu ilk gün/), {
    target: { value: "2026-12-30" },
  });
  await press(/^Fiyatlar/);
  expect(asked()).toBe(false);
  // Another tab would drop it, and asks.
  await press(/^Kurallar/);
  expect(asked()).toBe(true);
}, 60_000);

it("keeps a half-drawn sketch", async () => {
  const rental = openRental();
  rental.call("vehicles.damage.mark", {
    vehicle: rental.clio.id,
    marks: [{ partCode: "hood", kind: "scratched", size: "small" }],
  });
  show(
    { ...rental, program: PROGRAM },
    {
      view: "vehicle",
      id: rental.clio.id,
      tab: "damage",
    }
  );
  await waitFor(() => {
    fireEvent.click(screen.getByRole("button", { name: "Krokiyi düzenle" }));
    screen.getByRole("button", { name: "Krokiyi kaydet" });
  });
  fireEvent.click(await screen.findByRole("button", { name: /hasarı sil/u }));
  await press(/^Hasar/);
  expect(asked()).toBe(false);
}, 60_000);
