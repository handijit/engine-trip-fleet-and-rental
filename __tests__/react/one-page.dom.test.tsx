import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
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

const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const box = (name: RegExp): HTMLInputElement =>
  screen.getByRole("textbox", { name });
const isClosed = (name: string): boolean =>
  screen.getByText(name).closest("details")?.open === false;

/** A company's rental of four days, 4.000 TL, with 1.000 TL held in cash. */
const rented = () => {
  const rental = openRental({ program: PROGRAM });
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
  rental.call("billing.deposit.take", {
    source: rental.contractRef(id),
    kind: "cash",
    amount: tl(1_000),
  });
  return { ...rental, firm, id };
};

describe("one page", { timeout: 60_000 }, () => {
  afterEach(cleanup);

  it("closes a rental's account as it proposes", async () => {
    const { back, detail, go, id, out, world } = rented();
    out(id);
    go("2026-12-26T12:00");
    // 300 km over at 2 TL.
    back(id, { km: 41_500 });
    show({ world }, { view: "return", id });
    await screen.findByTestId("return-account");
    expect(box(/^Teminattan düşülecek/).value).toBe("1.000,00");
    expect(box(/^Tahsil edilecek/).value).toBe("3.600,00");
    fireEvent.click(screen.getByRole("radio", { name: "Kart" }));
    press("Hesabı kapat");
    await waitFor(() => {
      expect(detail(id)).toMatchObject({
        status: "closed",
        money: { open: 0, held: 0 },
      });
    });
  });

  it("says what goes back of a rent paid ahead, and gives it on the same page", async () => {
    const {
      back,
      balance,
      call,
      contractRef,
      detail,
      firm,
      go,
      id,
      out,
      world,
    } = rented();
    out(id);
    call("billing.collect", {
      source: contractRef(id),
      amount: tl(4_000),
      method: "wire_transfer",
    });
    go("2026-12-25T12:00");
    back(id);
    show({ world }, { view: "return", id });
    await screen.findByTestId("return-account");
    expect(
      screen.queryByRole("textbox", { name: /^Müşteriye geri verilecek/ })
    ).toBeNull();
    fireEvent.change(box(/^Kiradan indirim/), { target: { value: "1000" } });
    fireEvent.change(box(/^İndirimin nedeni/), {
      target: { value: "Erken iade" },
    });
    expect(box(/^Müşteriye geri verilecek/).value).toBe("1.000,00");
    press("Hesabı kapat");
    await waitFor(() => {
      expect(detail(id).status).toBe("closed");
    });
    expect(balance(firm)).toBe(0);
  });

  it("gives and takes the vehicle with its km and fuel, the damage only when asked", async () => {
    const { detail, id, world } = rented();
    show({ world }, { view: "handover", id, kind: "out" });
    await screen.findByTestId("handover");
    expect(isClosed("Diğer bilgiler")).toBe(true);
    expect(screen.queryByText(/Ön tampon/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Dolu" }));
    press("Teslim et");
    await waitFor(() => {
      expect(detail(id).status).toBe("open");
    });
  });

  it("asks a new rental what it lacks, the prefilled terms closed", async () => {
    const { world } = rented();
    show({ world }, { view: "rental-new" });
    await screen.findByTestId("rental-new");
    expect(isClosed("Ek kalemler ve diğer koşullar")).toBe(true);
    press("Sözleşmeyi kaydet");
    await screen.findByText("Araç sınıfını seçin.");
    screen.getByText("Kiracıyı seçin.");
    screen.getByText("Güvencenin türünü seçin.");
  });
});
