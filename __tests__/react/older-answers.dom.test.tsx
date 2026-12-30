// The answer to an older question comes after the newer one's: the newer one stays on the screen.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import type { Route } from "../../lib/react/routes";
import { settle } from "../support/late";
import { openRental } from "../support/rental";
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

afterEach(cleanup);

/** One answer kept back: whether it was asked for, and what lets it go. */
const keptBack = () => {
  let release = (): void => undefined;
  const answer = new Promise<void>((done) => {
    release = done;
  });
  const kept = {
    isAsked: false,
    wait: (): Promise<void> => {
      kept.isAsked = true;
      return answer;
    },
    letGo: async (): Promise<void> => {
      release();
      await settle();
      await settle();
    },
  };
  return kept;
};

const people = () => {
  const rental = openRental();
  rental.customer("Demir Ltd.", { kind: "company" });
  rental.customer("Kaya Ltd.", { kind: "company" });
  rental.customer("Ali Şahıs");
  return { ...rental, program: PROGRAM };
};
type Listing = {
  readonly search?: string;
  readonly limit?: number;
  readonly filters?: unknown;
};

describe("an older answer that comes last", () => {
  it("of a search typed before", async () => {
    const old = keptBack();
    show(
      people(),
      { view: "customers", tab: "company" } as Route,
      (channel, input) =>
        channel === "party.account:list" &&
        (input as Listing).search === "Demir"
          ? old.wait()
          : undefined
    );
    await screen.findByText("Demir Ltd.");
    const search = screen.getByRole("searchbox", { name: /Ad, telefon/ });
    fireEvent.change(search, { target: { value: "Demir" } });
    await waitFor(() => expect(old.isAsked).toBe(true));
    fireEvent.change(search, { target: { value: "Kaya" } });
    await waitFor(() => expect(screen.queryByText("Demir Ltd.")).toBeNull());
    await old.letGo();
    expect(screen.queryByText("Kaya Ltd.")).not.toBeNull();
    expect(screen.queryByText("Demir Ltd.")).toBeNull();
  });

  it("of the tab before", async () => {
    const old = keptBack();
    show(
      people(),
      { view: "customers", tab: "all" } as Route,
      (channel, input) =>
        channel === "party.account:list" &&
        // The tab's own count asks for one row.
        (input as Listing).limit !== 1 &&
        JSON.stringify((input as Listing).filters).includes("company")
          ? old.wait()
          : undefined
    );
    await screen.findByText("Ali Şahıs");
    fireEvent.click(screen.getByRole("tab", { name: /^Kurumsal/ }));
    await waitFor(() => expect(old.isAsked).toBe(true));
    fireEvent.click(screen.getByRole("tab", { name: /^Bireysel/ }));
    await screen.findByText("Ali Şahıs");
    await old.letGo();
    expect(screen.queryByText("Ali Şahıs")).not.toBeNull();
    expect(screen.queryByText("Demir Ltd.")).toBeNull();
  });

  it("of the invoice as it was before it was issued", async () => {
    const { rental, invoice: id } = drafted(null);
    const read = "billing.invoice.detail";
    let isPressed = false;
    const old = keptBack();
    show(rental, { view: "invoice", id }, (channel) =>
      isPressed && channel === read && !old.isAsked ? old.wait() : undefined
    );
    const issue = await screen.findByRole("button", { name: "Faturayı kes" });
    isPressed = true;
    fireEvent.click(issue);
    await waitFor(() =>
      expect(rental.get("billing.invoice", id)["status"]).not.toBe("draft")
    );
    await settle();
    await old.letGo();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Faturayı kes" })).toBeNull()
    );
  });
});
