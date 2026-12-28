// "Faturayı kes" asks once why lines have no VAT, suggests nothing, and issues with the answer.
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { drafted } from "../support/untaxed";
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

const issue = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: "Faturayı kes" }));
};

describe("the invoice's page", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("asks for the reason of a line without VAT before it issues", async () => {
    const { rental, invoice } = drafted(0);
    const asked: unknown[] = [];
    show(
      rental,
      { view: "invoice", id: invoice },
      undefined,
      (channel, input) => {
        if (channel === "billing.invoice.issue") asked.push(input);
      }
    );
    await issue();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).not.toContain("351");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Faturayı kes" })
    );
    expect(asked).toEqual([]);
    fireEvent.click(within(dialog).getByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: /^325/ }));
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Faturayı kes" })
    );
    await waitFor(() =>
      expect(asked).toEqual([expect.objectContaining({ exemption: "325" })])
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Faturayı kes" })).toBeNull()
    );
    expect(rental.get("billing.invoice", invoice)["status"]).not.toBe("draft");
  });

  it("issues at once when every line has VAT", async () => {
    const { rental, invoice } = drafted(null);
    show(rental, { view: "invoice", id: invoice });
    await issue();
    await waitFor(() =>
      expect(rental.get("billing.invoice", invoice)["status"]).not.toBe("draft")
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
