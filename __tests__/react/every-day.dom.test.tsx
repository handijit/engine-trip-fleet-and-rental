// A list and a statement open with every record there is; only the user narrows them.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { pick } from "../support/late";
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

/** A rental of three years ago with its receipt and invoice, and today's quiet. */
const longAgo = () => {
  // The file's clock never goes back: its first day is the oldest one.
  const clock = { now: Date.parse("2023-12-22T12:00:00+03:00") };
  const rental = openRental({ now: () => clock.now++ });
  const renter = rental.driver("Eski Müşteri");
  const { id, code } = rental.save({
    customer: renter.id,
    drivers: [{ customer: renter.id }],
    startsAt: "2023-12-22T12:00",
    endsAt: "2023-12-26T12:00",
    total: tl(4_000),
    manualReason: "Anlaşma",
  });
  rental.sign(rental.out(id));
  rental.call("billing.collect", {
    source: rental.contractRef(id),
    amount: tl(1_000),
    method: "wire_transfer",
  });
  clock.now = Date.parse("2023-12-26T11:00:00+03:00");
  rental.sign(rental.back(id));
  rental.call("billing.invoice.draft", { source: rental.contractRef(id) });
  clock.now = Date.parse("2026-12-28T10:00:00+03:00");
  return { rental, renter, code };
};

describe("a record of three years ago", { timeout: 60_000 }, () => {
  it.each([
    ["the rentals", { view: "rentals", tab: "all" }],
    ["the collections", { view: "till", tab: "collections" }],
    ["the invoices", { view: "till", tab: "invoices" }],
  ] as [string, Route][])("is in %s as they open", async (_name, route) => {
    const { rental } = longAgo();
    show({ ...rental, program: PROGRAM }, route);
    expect(await screen.findByText("Eski Müşteri")).toBeTruthy();
  });

  it("is on the statement as it opens, and what came before a chosen day is carried", async () => {
    const { rental, renter } = longAgo();
    const asked: unknown[] = [];
    show(
      { ...rental, program: PROGRAM },
      { view: "customer", id: renter.id, tab: "account" } as Route,
      undefined,
      (channel, input) => {
        if (channel === "party.account.statement") asked.push(input);
      }
    );
    const days = (): (string | null)[] =>
      [...document.querySelectorAll("tbody tr td:first-child")].map(
        (cell) => cell.textContent
      );
    await waitFor(() => {
      expect(days()).toContain("22.12.2023");
    });
    expect(asked).toEqual([{ customer: renter.id }]);
    expect(screen.queryByText(/devreden/i)).toBeNull();

    await pick(/^Dönem/, /^Tarih seç/);
    const [from] = [
      ...document.querySelectorAll<HTMLInputElement>(".hd-period input"),
    ];
    fireEvent.change(from as HTMLInputElement, {
      target: { value: "2026-12-01" },
    });
    fireEvent.blur(from as HTMLInputElement);
    await waitFor(() =>
      expect(asked.at(-1)).toEqual({ customer: renter.id, from: "2026-12-01" })
    );
    expect(await screen.findByText(/devreden/i)).toBeTruthy();
  });
});
