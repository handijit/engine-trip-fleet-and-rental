// A notice outlives the page it came from: its button still opens the record.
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

it("a deleted customer is taken back from the notice, and its page opens", async () => {
  const rental = openRental();
  const { id } = rental.customer("Demir Ltd.", { kind: "company" });
  show({ ...rental, program: PROGRAM }, { view: "customer", id } as Route);
  await screen.findByRole("heading", { name: "Demir Ltd." });
  fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
  const question = await screen.findByRole("dialog");
  fireEvent.click(within(question).getByRole("button", { name: "Sil" }));
  // The record's tab is gone with it; the notice is not.
  await screen.findByTestId("customers");
  fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
  await screen.findByRole("heading", { name: "Demir Ltd." });
  expect(rental.list("party.account", { search: "Demir" }).total).toBe(1);
});

it("the notice of a like customer opens that one from another tab too", async () => {
  const rental = openRental();
  rental.customer("Ali Kara");
  show({ ...rental, program: PROGRAM }, {
    view: "customers",
    isAdding: true,
  } as Route);
  const dialog = await screen.findByTestId("record-dialog-customer");
  fireEvent.change(within(dialog).getByTestId("field-name"), {
    target: { value: "Ali Kara" },
  });
  fireEvent.change(within(dialog).getByTestId("field-phone"), {
    target: { value: "05321112233" },
  });
  fireEvent.submit(dialog.querySelector("form") as HTMLFormElement);
  const open = await screen.findByRole("button", { name: "Kaydı aç" });
  await waitFor(() =>
    expect(screen.queryByTestId("record-dialog-customer")).toBeNull()
  );
  // Another tab comes to the front before the notice is pressed.
  fireEvent.click(screen.getByRole("button", { name: "Geri" }));
  await screen.findByTestId("customers");
  fireEvent.click(open);
  await screen.findByRole("heading", { name: "Ali Kara" });
});
