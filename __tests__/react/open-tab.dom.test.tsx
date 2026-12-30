// A page left open in its tab says what is so when it comes back on view, not what was so when it was left.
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
import { SAMPLE } from "../../host/sample";
import { openRental } from "../support/rental";
import { openTrip, tl } from "../support/trip";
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

const DAYS = [1_450, 1_300, 1_200, 1_100, 950];
/** Fiyatlar on view, and the ways to leave it, to change its list elsewhere and to come back. */
const openPrices = async () => {
  const rental = openRental();
  rental.prices([[rental.economy, DAYS]]);
  show({ ...rental, program: PROGRAM }, { view: "prices" });
  await screen.findByText("1.450,00 TL");
  const strip = (name: RegExp) =>
    fireEvent.click(screen.getByRole("button", { name }));
  return {
    leave: async () => {
      strip(/^Boşta/);
      await screen.findByRole("heading", { name: "Araçlar" });
    },
    /** As an import writes it. */
    draft: (first: number) =>
      rental.call("rates.tariff.save", {
        effectiveFrom: "2026-12-22",
        version: null,
        lines: [
          {
            classId: rental.economy.id,
            season: null,
            prices: [first, ...DAYS.slice(1)].map(tl),
            weekend: null,
          },
        ],
      }),
    back: () =>
      fireEvent.click(
        within(
          screen.getByRole("navigation", { name: "Açık sekmeler" })
        ).getByRole("button", { name: "Fiyatlar" })
      ),
  };
};

it("shows the price list that came while its tab was in the back", async () => {
  const { back, draft, leave } = await openPrices();
  await leave();
  draft(1_470);
  back();
  await screen.findByText("1.470,00 TL");
  expect(screen.queryByText("1.450,00 TL")).toBeNull();
});

// A window that led to another page is done with: it does not wait, filled in, in the tab behind.
const backTo = async (name: string): Promise<void> => {
  fireEvent.click(
    await within(
      screen.getByRole("navigation", { name: "Açık sekmeler" })
    ).findByRole("button", { name })
  );
  await screen.findByRole("heading", { name });
  expect(screen.queryByRole("dialog")).toBeNull();
};
const openRentals = async (action: string): Promise<void> => {
  const rental = openRental();
  rental.prices([[rental.economy, DAYS]]);
  show({ ...rental, program: PROGRAM }, { view: "rentals" });
  fireEvent.click(
    await screen.findByRole("button", { name: /Diğer işlemler/ })
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
};

it("leaves no question behind once a free class is rented", async () => {
  await openRentals("Müsaitlik sor");
  fireEvent.click(await screen.findByRole("button", { name: /: kirala$/ }));
  await screen.findAllByRole("heading", { name: "Yeni kiralama" });
  await backTo("Kiralamalar");
}, 60_000);

it.each(["Müsaitlik sor", "Rezervasyon yap"])(
  "leaves no filled form behind once a reservation is made: %s",
  async (action) => {
    await openRentals(action);
    if (action === "Müsaitlik sor")
      fireEvent.click(
        await screen.findByRole("button", { name: /: rezervasyon yap$/ })
      );
    const form = within(await screen.findByTestId("record-dialog-reservation"));
    for (const [name, value] of [
      [/^(?:Ad|Müşteri)/, "Ayşe Kaya"],
      [/^Telefon/, "0532 610 44 18"],
    ] as const)
      fireEvent.change(form.getByRole("combobox", { name }), {
        target: { value },
      });
    if (action === "Rezervasyon yap") {
      fireEvent.click(form.getByRole("combobox", { name: /Araç sınıfı/ }));
      fireEvent.click(await screen.findByRole("option", { name: /Ekonomi/ }));
      for (const [field, value] of [
        ["pickup_at", "2026-12-23T10:00"],
        ["return_at", "2026-12-25T10:00"],
      ] as const)
        fireEvent.change(form.getByTestId(`field-${field}`), {
          target: { value },
        });
    }
    fireEvent.click(form.getByRole("button", { name: "Kaydet" }));
    await screen.findByText("Rezervasyon kaydedildi.");
    await screen.findByRole("heading", { name: "Ayşe Kaya" });
    await backTo("Kiralamalar");
  },
  60_000
);

const sampleOf = () => {
  const trip = openTrip({ program: PROGRAM, sector: { sample: SAMPLE } });
  trip.call("sample.load");
  return trip;
};
/** Presses a way out of the window named, and comes back to the page it stood over. */
const leaveBy = async (
  window: string,
  way: RegExp | string,
  title: string
): Promise<void> => {
  const [first] = await within(await screen.findByTestId(window)).findAllByRole(
    "button",
    { name: way }
  );
  fireEvent.click(first as HTMLElement);
  await waitFor(() => expect(screen.queryByTestId(window)).toBeNull());
  await backTo(title);
};
const pressRow = async (text: string): Promise<void> => {
  const cells = await screen.findAllByRole("cell", { name: text });
  fireEvent.click(cells[0] as HTMLElement);
};

it("leaves no charge behind once its rental is opened", async () => {
  const trip = sampleOf();
  const charge = trip
    .list("charges.chargeback", { limit: 100 })
    .rows.find((row) => row["contract_code"] !== null);
  show(trip, { view: "charges", tab: "all" });
  await pressRow(String(charge?.["plate"]));
  await leaveBy("charge-panel", "Kiralamayı aç", "Ceza ve geçişler");
}, 60_000);

it.each(["customer", "vehicle"])(
  "leaves no wanted vehicle's panel behind once its %s is opened",
  async (way) => {
    const trip = sampleOf();
    const wanted = trip.list("wanted.wanted", {
      filters: { state: ["matched"] },
    }).rows[0];
    const name = String(wanted?.["customer_name"]);
    show(trip, { view: "wanted", tab: "matched" });
    await pressRow(name);
    await leaveBy(
      "wanted-panel",
      way === "customer" ? name : / · /,
      "Arayışlar"
    );
  },
  60_000
);

it("leaves no question of one person's two cards behind once the other is opened", async () => {
  const rental = openRental({ program: PROGRAM });
  const phone = "0532 610 44 18";
  const [kept] = [
    rental.customer("Ayşe Kaya", { phone }),
    rental.customer("Ayşe Kaya", { phone }),
  ];
  show(rental, { view: "customer", id: kept.id });
  fireEvent.click(
    await screen.findByRole("button", { name: /Diğer işlemler/ })
  );
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Aynı kişiyi birleştir" })
  );
  await leaveBy("merge-dialog", "Ayşe Kaya", "Ayşe Kaya");
}, 60_000);
