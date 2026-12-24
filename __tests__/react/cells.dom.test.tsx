import {
  EngineProvider,
  ProgramFrame,
} from "@handijitcom/app-kit/program-react";
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { undeclaredCells } from "@handijitcom/qa";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { REF_FILTERS } from "../../lib/react/ref-filters";
import type { Route } from "../../lib/react/routes";
import { Screen } from "../../lib/react/screen";
import { DAY, openTrip, tl } from "../support/trip";
import type { Trip, Values } from "../support/trip";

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

/** Whose a vehicle left for sale is, and what they are paid. */
const consignedBy = (trip: Trip): Values => ({
  consignor: trip.customer("Araç Sahibi").id,
  consignor_price: tl(400_000),
  purchase_price: null,
});

/** A screen over the world's own channels, in the program's frame. */
const show = (trip: Trip, route: Route): void => {
  const bridge = {
    invoke: (
      channel: string,
      input: { channel: string; input: unknown }
    ): Promise<unknown> => {
      switch (channel) {
        case "program:invoke":
          return Promise.resolve(trip.world.answer(input.channel, input.input));
        case "program:info":
          return Promise.resolve({
            name: "Program",
            version: "1.0.0",
            readOnly: false,
          });
        case "encryption:state":
          return Promise.resolve({ status: "off" });
        default:
          return Promise.resolve([]);
      }
    },
  } as never;
  Object.assign(window, {
    desktop: {
      invoke: () => Promise.resolve(null),
      on: () => () => undefined,
      platform: "darwin",
    },
  });
  render(
    <ProgramFrame<Route>
      name="Program"
      glyph={"program-frame" as never}
      bridge={bridge}
      initial={route}
      items={[]}
      settings={
        { id: "settings", route: { view: "settings" }, icon: null } as never
      }
      help={[]}
      helpScreenOf={() => "today" as never}
    >
      {(now) => (
        <EngineProvider
          profile={PROGRAM}
          terms={PROGRAM.lookup}
          records={ALL_RECORDS}
          refFilters={REF_FILTERS}
        >
          <Screen route={now} bridge={bridge} />
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

describe("the tables", { timeout: 120_000 }, () => {
  it("say of every amount, measure and phone whether it is typed in its cell", async () => {
    const trip = openTrip({ program: PROGRAM, sector: { sample: SAMPLE } });
    trip.call("sample.load");
    const first = (record: string, filters = {}): string =>
      trip.list(record, { filters, limit: 1 }).rows[0]?.id as string;
    const rental = first("rental.contract", { state: ["closed"] });
    const vehicle = first("vehicles.vehicle");
    const partners = first("stock.vehicle", { ownership: ["partnership"] });
    const buyer = trip.list("deals.deal", { limit: 1 }).rows[0]?.["buyer"];
    const routes: Route[] = [
      ...(["reservations", "open", "all"] as const).map(
        (tab) => ({ view: "rentals", tab }) as const
      ),
      ...(["all", "off", "documents", "classes"] as const).map(
        (tab) => ({ view: "vehicles", tab }) as const
      ),
      ...["upkeep", "expenses", "rentals"].map(
        (tab) => ({ view: "vehicle", id: vehicle, tab }) as const
      ),
      ...["drivers", "account", "notice"].map(
        (tab) => ({ view: "rental", id: rental, tab }) as const
      ),
      { view: "charges", tab: "all" },
      { view: "stock", tab: "all" },
      ...["summary", "expenses", "interests"].map(
        (tab) => ({ view: "stock-vehicle", id: partners, tab }) as const
      ),
      { view: "appraisals", tab: "open" },
      { view: "deals", tab: "all" },
      ...["account", "shares"].map(
        (tab) => ({ view: "deal", id: first("deals.deal"), tab }) as const
      ),
      { view: "wanted", tab: "open" },
      { view: "customers", tab: "all" },
      ...["deals", "wanted", "account"].map(
        (tab) => ({ view: "customer", id: buyer as string, tab }) as const
      ),
      ...(["collections", "deposits", "invoices", "till"] as const).map(
        (tab) => ({ view: "till", tab }) as const
      ),
      { view: "day-ends" },
      { view: "prices", tab: "extras" },
      { view: "staff", tab: "all" },
    ];
    const open: string[] = [];
    let drawn = 0;
    for (const route of routes) {
      show(trip, route);
      await vi
        .waitFor(
          () =>
            expect(document.querySelector("tbody tr, [role=alert]")).not.toBe(
              null
            ),
          { timeout: 5_000 }
        )
        .catch(() => open.push(`${JSON.stringify(route)}: no table`));
      await act(async () => {
        await Promise.resolve();
      });
      drawn += document.querySelectorAll("tbody tr").length;
      open.push(
        ...undeclaredCells().map((cell) => `${JSON.stringify(route)}: ${cell}`)
      );
      cleanup();
    }
    expect(open).toEqual([]);
    expect(drawn).toBeGreaterThan(200);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("are typed in place: a price in a list, a plan's months, who asks about a vehicle", async () => {
    const trip = openTrip({ program: PROGRAM });
    const car = trip.stock({ list_price: tl(600_000) });
    const sold = trip.stock({ ownership: "consignment", ...consignedBy(trip) });
    trip.call("stock.returnToOwner", { vehicle: sold.id, day: DAY });
    const cell = async (row: string, column: string): Promise<HTMLElement> => {
      const line = (await screen.findByText(row)).closest("tr") as HTMLElement;
      const at = [
        ...(line.closest("table") as HTMLTableElement).querySelectorAll(
          "thead th"
        ),
      ].findIndex((heading) => heading.textContent === column);
      return line.children[at] as HTMLElement;
    };
    const type = async (
      place: HTMLElement,
      role: "textbox",
      value: string
    ): Promise<void> => {
      const button = place.querySelector<HTMLElement>("[data-ui-cell-stop]");
      await act(async () => {
        fireEvent.click(button as HTMLElement);
        await Promise.resolve();
      });
      const field = within(place).getByRole(role);
      fireEvent.change(field, { target: { value } });
      await act(async () => {
        fireEvent.keyDown(field, { key: "Enter" });
        await Promise.resolve();
      });
    };
    const isOpen = (place: HTMLElement): boolean =>
      place.querySelector("[data-ui-cell-stop]") !== null;

    show(trip, { view: "stock", tab: "all" });
    await type(
      await cell(String(car["plate"]), "Liste fiyatı"),
      "textbox",
      "650.000"
    );
    await waitFor(() =>
      expect(trip.get("stock.vehicle", car.id)["list_price"]).toBe(tl(650_000))
    );
    // What left the stock no longer changes.
    expect(isOpen(await cell(String(sold["plate"]), "Liste fiyatı"))).toBe(
      false
    );
    cleanup();

    const own = trip.vehicle(trip.vehicleClass("Ekonomi"));
    trip.call("upkeep.plan.set", {
      vehicle: own.id,
      name: "Yağ bakımı",
      everyMonths: 6,
      everyKm: null,
      startOn: "2026-12-01",
    });
    show(trip, { view: "vehicle", id: own.id, tab: "upkeep" });
    await type(await cell("Yağ bakımı", "Kaç ayda bir"), "textbox", "12");
    const plan = () =>
      trip.call<Record<string, unknown>[]>("upkeep.plan.list", {
        vehicle: own.id,
      })[0];
    await waitFor(() =>
      expect(plan()).toMatchObject({
        everyMonths: 12,
        everyKm: null,
        startOn: "2026-12-01",
      })
    );
    cleanup();

    show(trip, { view: "stock-vehicle", id: car.id, tab: "interests" });
    const add = await screen.findByRole("button", { name: "İlgi kaydı ekle" });
    fireEvent.click(add);
    const note = document.querySelector("tbody tr") as HTMLElement;
    await type(note.children[2] as HTMLElement, "textbox", "0532 111 22 33");
    await act(async () => {
      fireEvent.blur(note);
      await new Promise((done) => setTimeout(done, 20));
    });
    await waitFor(() =>
      expect(
        trip.call("stock.interest.list", { vehicle: car.id })
      ).toMatchObject([{ phone: "+905321112233", source: "listing" }])
    );
  });

  it("say an expense's VAT at the end, and ask when the paper has another", async () => {
    const trip = openTrip({ program: PROGRAM });
    const own = trip.vehicle(trip.vehicleClass("Ekonomi"));
    show(trip, { view: "vehicle", id: own.id, tab: "expenses" });
    fireEvent.click(await screen.findByRole("button", { name: "Masraf ekle" }));
    const box = within(await screen.findByRole("dialog"));
    fireEvent.click(box.getByRole("combobox", { name: /Tür/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Onarım" }));
    const amount = box.getByRole("textbox", { name: /Tutar/ });
    const vat = box.getByRole<HTMLInputElement>("textbox", { name: /KDV$/ });
    fireEvent.change(amount, { target: { value: "1000" } });
    fireEvent.blur(amount);
    expect(vat.value).toMatch(/^200/);
    expect(box.getByText("1.200,00 TL")).toBeTruthy();
    fireEvent.change(vat, { target: { value: "150" } });
    fireEvent.blur(vat);
    fireEvent.click(box.getByRole("button", { name: "Kaydet" }));
    expect(
      await screen.findByText("Hesaplanan KDV 200,00 TL, yazdığınız 150,00 TL.")
    ).toBeTruthy();
    expect(trip.list("vehicles.expense").total).toBe(0);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Kaydet" }).at(-1) as HTMLElement
    );
    await waitFor(() =>
      expect(trip.list("vehicles.expense").rows).toMatchObject([
        { expense_kind: "repair", amount: tl(1_000), total: tl(1_150) },
      ])
    );
  });

  it("offer no one who left as the salesperson", async () => {
    const trip = openTrip({ program: PROGRAM });
    const car = trip.stock({ list_price: tl(600_000) });
    trip.add("staff.employee", { name: "Çalışan Kişi", active: true });
    trip.add("staff.employee", { name: "Ayrılan Kişi", active: false });
    show(trip, { view: "stock-vehicle", id: car.id, tab: "summary" });
    fireEvent.click(await screen.findByRole("button", { name: "Satış aç" }));
    const box = within(await screen.findByRole("dialog"));
    fireEvent.click(box.getByRole("combobox", { name: /Satış danışmanı/ }));
    expect(
      await screen.findByRole("option", { name: "Çalışan Kişi" })
    ).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Ayrılan Kişi" })).toBeNull();
  });
});
