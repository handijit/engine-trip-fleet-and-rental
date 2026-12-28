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
import { tl } from "../support/trip";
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

const fromMenu = async (name: string): Promise<void> => {
  fireEvent.click(
    await screen.findByRole("button", { name: "Diğer işlemler" })
  );
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
const press = async (inside: HTMLElement, name: string): Promise<void> => {
  fireEvent.click(await within(inside).findByRole("button", { name }));
};

it("a rental's delivery, its cancelling and the cancelling itself go back from its page", async () => {
  const rental = openRental();
  rental.prices([[rental.economy, [1_000, 1_000, 1_000, 1_000, 1_000]]]);
  const firm = rental.customer("Demir Ltd.", {
    kind: "company",
    tax_number: "9876543217",
  });
  const { id } = rental.save({
    customer: firm.id,
    isConsumer: false,
    drivers: [{ customer: rental.driver("Ali Demir").id }],
  });
  rental.call("billing.collect", {
    source: rental.contractRef(id),
    amount: tl(1_000),
    method: "cash",
  });
  rental.sign(rental.out(id));
  show({ ...rental, program: PROGRAM }, { view: "rental", id } as Route);

  await fromMenu("Teslimi geri al");
  await press(await screen.findByRole("dialog"), "Teslimi geri al");
  await waitFor(() => expect(rental.detail(id).status).toBe("draft"));

  await fromMenu("Kiralamayı iptal et");
  const dialog = await screen.findByTestId("cancel-dialog");
  const form = dialog.querySelector("form") as HTMLFormElement;
  fireEvent.submit(form);
  // Where the money goes is asked, never assumed; the reason is not.
  expect(
    await within(dialog).findByText("Paranın ne olduğunu seçin.")
  ).toBeTruthy();
  expect(rental.detail(id).status).toBe("draft");
  fireEvent.click(within(dialog).getByText("Geri verdim"));
  fireEvent.submit(form);
  await waitFor(() => expect(rental.detail(id).status).toBe("cancelled"));
  expect(rental.balance(firm)).toBe(0);

  await fromMenu("İptali geri al");
  await press(await screen.findByRole("dialog"), "İptali geri al");
  await waitFor(() => expect(rental.detail(id).status).toBe("draft"));
});
