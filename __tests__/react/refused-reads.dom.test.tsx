// A list asked for by something its record does not know is refused every time, and a screen that
// shows only what arrived stays empty: no screen, tab or dialog asks what the engine refuses.
import { isProgramRefusal } from "@handijitcom/app-kit";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sample";
import type { Route } from "../../lib/react/routes";
import { settle } from "../support/late";
import { DAY, openTrip, tl } from "../support/trip";
import type { Row, Values } from "../support/trip";
import { show } from "../support/window";

// The frame around a program's screens: its updates and licence are other packages' screens.
vi.mock("@handijitcom/electron/renderer", () => ({
  getTheme: () => Promise.resolve({ preference: "system", resolved: "light" }),
  onThemeChange: () => () => undefined,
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

const TABS = {
  vehicles: [
    "available",
    "rented",
    "off",
    "documents",
    "all",
    "classes",
    "checklist",
    "rules",
  ],
  stock: [
    "in_stock",
    "reserved",
    "consignment",
    "partnership",
    "sold",
    "all",
    "rules",
  ],
  customers: [
    "person",
    "company",
    "buyers",
    "sellers",
    "partners",
    "debtors",
    "risky",
    "all",
  ],
  staff: ["active", "left", "all"],
  rentals: [
    "reservations",
    "draft",
    "open",
    "overdue",
    "closing",
    "papers",
    "all",
    "rules",
  ],
  charges: ["unmatched", "matched", "charged", "disputed", "all"],
  appraisals: ["open", "accepted", "rejected", "expired"],
  deals: ["board", "all"],
  wanted: ["matched", "open", "closed"],
  till: ["collections", "payments", "advances", "deposits", "invoices", "till"],
  prices: ["list", "extras", "rules"],
} as const;
const CUSTOMER_PAGE = [
  "customer",
  "party.account",
  ["summary", "account", "files"],
] as const;
/** A record's pages: its list, how many of its rows are opened, and their tabs. */
const PAGES = [
  [
    "vehicle",
    "vehicles.vehicle",
    ["summary", "expenses", "damage", "upkeep", "files"],
  ],
  [
    "stock-vehicle",
    "stock.vehicle",
    ["summary", "expenses", "damage", "interests", "files", "listing"],
  ],
  CUSTOMER_PAGE,
  [
    "rental",
    "rental.contract",
    ["summary", "drivers", "handover", "account", "notice", "history"],
  ],
  ["deal", "deals.deal", ["summary", "account", "tradein", "files", "shares"]],
  ["reservation", "rental.reservation", [undefined]],
  ["appraisal", "stock.appraisal", [undefined]],
] as const;

type Refusal = {
  readonly at: string;
  readonly channel: string;
  readonly answer: string;
};

const partOf = (left: readonly string[]) =>
  defineTripProgram({
    id: "part",
    name: "Part",
    glyph: "program-frame",
    modules: MODULE_LIST.filter((module) => !left.includes(module)),
  });
/** The host with both, and each program sold on its own: what the other one keeps is not asked. */
const RENTAL_ONLY = ["rates", "rental", "charges"];
const GALLERY_ONLY = ["staff", "stock", "wanted", "deals"];
const PROGRAMS = {
  both: { program: PROGRAM, sample: SAMPLE, isLeft: () => false },
  rental: {
    program: partOf(GALLERY_ONLY),
    sample: RENTAL_SAMPLE,
    isLeft: (view: string) => /^(stock|appraisal|deal|wanted|staff)/.test(view),
  },
  gallery: {
    program: partOf(RENTAL_ONLY),
    sample: GALLERY_SAMPLE,
    isLeft: (view: string) =>
      /^(vehicles$|rental|reservation|charges|prices|calendar)/.test(view),
  },
} as const;

/** Acts of a menu that write at once: a refusal of theirs is said to the user. */
const ACTS: ReadonlySet<string> = new Set(["billing.invoice.draft"]);

const opened = (part: keyof typeof PROGRAMS) => {
  const { program, sample, isLeft } = PROGRAMS[part];
  const trip = {
    ...openTrip({ program, sector: { sample } }),
    program,
  };
  trip.call("sample.load");
  const refused: Refusal[] = [];
  let asked = 0;
  const draw = async (route: Route): Promise<void> => {
    cleanup();
    if (isLeft(route.view)) return;
    show(trip, route, undefined, (channel, _, answer) => {
      asked += 1;
      if (
        (answer instanceof Error || isProgramRefusal(answer)) &&
        !ACTS.has(channel)
      )
        refused.push({
          at: JSON.stringify(route),
          channel,
          answer:
            answer instanceof Error ? answer.message : JSON.stringify(answer),
        });
    });
    await settle();
    await settle();
  };
  return { ...trip, asked: () => asked, draw, refused };
};

describe("no screen asks what is refused", { timeout: 120_000 }, () => {
  afterEach(cleanup);

  it.each(["both", "rental", "gallery"] as const)(
    "in the lists and their tabs (%s)",
    async (part) => {
      const { asked, draw, refused } = opened(part);
      for (const [view, tabs] of Object.entries(TABS))
        for (const tab of tabs) await draw({ view, tab } as Route);
      for (const view of [
        "today",
        "calendar",
        "day-end",
        "day-ends",
        "reports",
        "rental-new",
        "stock-new",
        "charges-import",
        "import",
        "settings",
      ])
        await draw({ view } as Route);
      await draw({ view: "calendar", isAsking: true });
      for (const view of ["customers", "deals", "staff", "till", "wanted"])
        await draw({ view, isAdding: true } as Route);
      await draw({ view: "appraisal", id: null });
      expect(asked()).toBeGreaterThan(100);
      expect(refused).toEqual([]);
    }
  );

  it.each([
    ...PAGES.map((page) => ["both", ...page] as const),
    ...(["rental", "gallery"] as const).map(
      (part) => [part, ...CUSTOMER_PAGE] as const
    ),
  ])(
    "in %s on the page of a %s, its tabs and its dialogs",
    async (part, view, channel, tabs) => {
      const { draw, list, refused } = opened(part);
      const { rows } = list(channel, { limit: 100 });
      // One of every state it can be in.
      const kinds = new Map(
        rows.map((row) => [
          ["state", "status", "stage", "kind", "ownership"]
            .map((key) => row[key])
            .join(),
          row.id,
        ])
      );
      const tried = new Set<string>();
      for (const id of kinds.values()) {
        for (const tab of tabs)
          await draw({
            view,
            id,
            ...(tab === undefined ? {} : { tab }),
          } as Route);
        await draw({ view, id } as Route);
        const more = screen.queryByRole("button", { name: "Diğer işlemler" });
        if (more === null) continue;
        fireEvent.click(more);
        await settle();
        const names = screen
          .queryAllByRole("menuitem")
          .map((item) => item.textContent ?? "");
        for (const name of names) {
          // The same act opens the same form, whatever the record is in.
          if (/yazdır|kopyala/iu.test(name) || tried.has(name)) continue;
          tried.add(name);
          await draw({ view, id } as Route);
          fireEvent.click(
            screen.getByRole("button", { name: "Diğer işlemler" })
          );
          await settle();
          const item = screen
            .queryAllByRole("menuitem")
            .find(({ textContent }) => textContent === name);
          if (item !== undefined) fireEvent.click(item);
          await settle();
          await settle();
        }
      }
      expect(refused).toEqual([]);
    }
  );

  it("on the page of a record that was cancelled, given back, merged or came back damaged", async () => {
    const { call, change, customer, days, draw, get, list, refused, stock } =
      opened("both");
    const first = (channel: string, filters: Values): string =>
      list(channel, { filters, limit: 1 }).rows[0]!.id;
    const contract = first("rental.contract", { state: ["draft"] });
    call("rental.contract.cancel", { contract, reason: "Vazgeçti" });
    const [one, other] = list("rental.reservation", { limit: 2 }).rows as [
      Row,
      Row,
    ];
    call("rental.reservation.cancel", {
      reservation: one.id,
      reason: "Vazgeçti",
    });
    const owned = stock({
      ownership: "consignment",
      consignor: customer("Emanet Veren").id,
      consignor_price: tl(500_000),
    });
    call("stock.returnToOwner", { vehicle: owned.id, day: DAY });
    const undone = first("deals.deal", { stage: ["delivered"] });
    call("deals.deliver.reverse", { deal: undone, reason: "Yanlış" });
    const vehicle = first("vehicles.vehicle", { state: ["available"] });
    change("vehicles.vehicle", get("vehicles.vehicle", vehicle), {
      status: "damaged",
    });
    const gone = customer("Veli Cann", { phone: "0532 610 44 18" });
    const kept = customer("Veli Can", { phone: "0532 610 44 18" });
    // Who was merged is gone; what was theirs stands on the page of who was kept.
    call("party.duplicates.merge", {
      keep: kept.id,
      merge: gone.id,
      version: gone.version,
    });
    const invoices = list("billing.invoice", { limit: 100 }).rows;
    const issued = invoices.find(({ status }) => status === "final")!;
    call("billing.invoice.cancel", { invoice: issued.id, reason: "Yanlış" });
    // The day a consumer is waited for has gone by.
    days(20);
    call("rental.reservation.noShow", {
      reservation: other.id,
      reason: "Gelmedi",
    });
    const pages: readonly (readonly [string, string, readonly string[]])[] = [
      ["rental", contract, ["summary", "drivers", "handover", "account"]],
      ["rental", contract, ["notice", "history"]],
      ["reservation", one.id, [""]],
      ["reservation", other.id, [""]],
      ["stock-vehicle", owned.id, ["summary", "expenses", "interests"]],
      ["vehicle", vehicle, ["summary", "damage", "upkeep"]],
      ["deal", undone, ["summary", "account", "shares"]],
      ["customer", kept.id, ["summary", "account"]],
      [
        "deal",
        first("deals.deal", { stage: ["cancelled"] }),
        ["summary", "account", "shares"],
      ],
      ...[issued, ...invoices.slice(0, 5)].map(
        ({ id }) => ["invoice", id, [""]] as const
      ),
    ];
    const unread: string[] = [];
    for (const [view, id, tabs] of pages)
      for (const tab of tabs) {
        await draw({ view, id, ...(tab === "" ? {} : { tab }) } as Route);
        if (screen.queryByRole("button", { name: "Yeniden dene" }) !== null)
          unread.push(`${view} ${tab}: ${document.body.textContent}`);
      }
    expect({ refused, unread }).toEqual({ refused: [], unread: [] });
  });
});
