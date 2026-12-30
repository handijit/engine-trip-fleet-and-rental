// A payment that may be a slip of the hand is asked about in its own dialog: "Düzelt" writes nothing
// and keeps what was typed, "Fazlasını da aldım" writes it.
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

it(
  "more than is owed is taken only after a yes",
  { timeout: 60_000 },
  async () => {
    const rental = openRental();
    const { id } = rental.customer("Ali Demir", { opening_balance: tl(500) });
    const total = (): number => rental.list("billing.payment").total;
    show({ ...rental, program: PROGRAM }, {
      view: "customer",
      id,
      tab: "account",
    } as Route);
    fireEvent.click(
      (
        await screen.findAllByRole("button", { name: "Tahsil et" })
      )[0] as Element
    );
    const dialog = await screen.findByTestId("collect-dialog");
    const amount = within(dialog).getByLabelText(/^Tutar/);
    fireEvent.change(amount, { target: { value: "5000" } });
    fireEvent.blur(amount);
    const submit = (): void => {
      fireEvent.submit(dialog.querySelector("form") as HTMLFormElement);
    };
    submit();
    fireEvent.click(await screen.findByRole("button", { name: "Düzelt" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Düzelt" })).toBeNull()
    );
    expect(total()).toBe(0);
    expect(screen.getByTestId("collect-dialog")).toBeTruthy();
    submit();
    fireEvent.click(
      await screen.findByRole("button", { name: "Fazlasını da aldım" })
    );
    await waitFor(() => expect(total()).toBe(1));
  }
);
