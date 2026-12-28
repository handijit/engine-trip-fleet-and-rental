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

/**
 * The browser stops the submit of a form that stands in another form, so "Kaydet" did nothing;
 * jsdom lets it through, hence the look at where the form stands.
 */
it.each([
  ["Satış aç", { view: "deals" }],
  ["Yeni arayış", { view: "wanted" }],
] as const)(
  "%s: a new customer is saved from inside the form and chosen in it",
  async (name, route) => {
    const gallery = openGallery({ program: PROGRAM });
    gallery.bought();
    show(gallery, route as Route);
    fireEvent.click(await screen.findByRole("button", { name }));
    fireEvent.click(
      await screen.findByRole("button", { name: /^Yeni müşteri$/ })
    );
    const dialog = await screen.findByTestId("record-dialog-customer");
    const form = dialog.querySelector("form") as HTMLFormElement;
    expect(form.parentElement?.closest("form")).toBeNull();
    fireEvent.change(within(dialog).getByTestId("field-name"), {
      target: { value: "Yeni Alıcı" },
    });
    fireEvent.change(within(dialog).getByTestId("field-phone"), {
      target: { value: "0532 111 22 33" },
    });
    fireEvent.submit(form);
    await waitFor(() =>
      expect(screen.queryByTestId("record-dialog-customer")).toBeNull()
    );
    // The form it was opened from stands, with the new customer in it.
    expect(
      await screen.findByRole("combobox", { name: /Alıcı|Müşteri/ })
    ).toHaveProperty("textContent", expect.stringContaining("Yeni Alıcı"));
    expect(gallery.list("party.account", { search: "Yeni Alıcı" }).total).toBe(
      1
    );
  }
);
