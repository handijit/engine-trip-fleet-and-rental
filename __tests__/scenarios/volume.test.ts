// S12: 300 vehicles, 100,000 contracts, 500,000 tolls and fines, 20,000 cards of stock, and an HGS
// file of 10,000 lines read over them, then a till of 250,000 movements with its invoices, deposits
// and sales, without ANALYZE as in a program. Run by hand (`VOLUME=1 npx vitest run volume`).
import { performance } from "node:perf_hooks";

import { newId } from "@handijitcom/data";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { expect, it } from "vitest";

import { contract as rentalOf, DAY, insert, openTrip } from "../support/trip";
import type { Row, Trip } from "../support/trip";
import { fillTill, neverCounted } from "../support/till-volume";
import {
  everyList,
  LIST_MS,
  say,
  slowOf,
  workOf,
} from "../support/volume-limits";
import type { Limit } from "../support/volume-limits";

const VEHICLES = 300;
const CONTRACTS = Number(process.env["VOLUME_CONTRACTS"] ?? 100_000);
const STOCK = Number(process.env["VOLUME_STOCK"] ?? 20_000);
const CUSTOMERS = Number(process.env["VOLUME_CUSTOMERS"] ?? 5_000);
const CHARGES = Number(process.env["VOLUME_CHARGES"] ?? 500_000);
const TOLLS = 10_000;
const IMPORTED = Number(process.env["VOLUME_IMPORTED"] ?? 1_000);
const NAMES = ["Aydın", "Bereket", "Çınar", "Demir", "Güneş", "İpek", "Şahin"];
const MODELS = [
  ["Fiat", "Egea"],
  ["Renault", "Clio"],
  ["Volkswagen", "Passat"],
  ["Ford", "Focus"],
] as const;
/** A plate of its own; Turkish plates have no Q, W or X. */
const LETTERS = "ABCDEFGHIJKLMNOPRSTU";
const plateOf = (city: string, index: number): string =>
  `${city} ${LETTERS.charAt(index % 20)}${LETTERS.charAt(Math.floor(index / 20) % 20)} ${String(1_000 + (index % 8_999))}`;

/** Five years of a long rental's months, charged as the engine charges them. */
const yearsOfMonths = (trip: Trip, renter: Row, vehicle: Row): number => {
  const [from, to] = ["2021-12-01", "2026-11-30"];
  const hours = {
    starts_at: `${from}T10:00`,
    ends_at: `${to}T18:00`,
  };
  const id = rentalOf(trip, renter, vehicle, {
    ...hours,
    kind: "long_term",
    status: "closed",
    total: 2_000_000,
  });
  insert(trip, "trip_rental_line", {
    ...hours,
    contract_id: id,
    vehicle_id: vehicle.id,
    status: "returned",
  });
  const {
    data: { db },
    services: { billingSchedule },
  } = trip.engine();
  const schedule = billingSchedule.saveSchedule({
    accountId: renter.id as never,
    sourceType: "trip.rental_contract",
    sourceId: id,
    amount: 2_000_000 as never,
    rule: { schema: 1, frequency: "monthly", start: from },
    startsOn: from,
    endsOn: to,
    proration: "daily",
    description: "Uzun dönem",
  });
  db.prepare(
    "UPDATE trip_rental_contract SET billing_schedule_id = ? WHERE id = ?"
  ).run(schedule.id, id);
  return billingSchedule.runSchedules({
    upTo: to,
    postedOn: to,
    scheduleIds: [schedule.id],
  }).created.length;
};

it.runIf(process.env["VOLUME"] === "1")(
  "answers the search, the lists, the calendar and the reports of a large file in time",
  () => {
    const [classes, vehicles, customers]: [Row[], Row[], Row[]] = [[], [], []];
    let started = performance.now();
    const trip = openTrip({
      isWatched: false,
      now: () => Date.now(),
      sector: {
        sample: (call, { today }) => {
          const add = (channel: string, values: object): Row =>
            call<{ row: Row }>(`${channel}:save`, values).row;
          for (const name of ["Ekonomi", "Orta", "Üst", "SUV", "Ticari"])
            classes.push(
              add("rates.vehicle-class", { code: name.slice(0, 3), name })
            );
          for (let index = 0; index < VEHICLES; index += 1)
            vehicles.push(
              add("vehicles.vehicle", {
                plate: plateOf("34", index),
                make: "Renault",
                model: "Clio",
                vehicle_class: (classes[index % 5] as Row).id,
                km: 10_000 + index,
                inspection_on: today,
              })
            );
          for (let index = 0; index < CUSTOMERS; index += 1)
            customers.push(
              add("party.account", {
                name: `${NAMES[index % 7] ?? ""} ${NAMES[(index * 3) % 7] ?? ""} ${String(index)}`,
                phone: `0533${String(index).padStart(7, "0")}`,
              })
            );
          for (let index = 0; index < STOCK; index += 1) {
            const [make, model] = MODELS[index % 4] as (typeof MODELS)[0];
            add("stock.vehicle", {
              plate: plateOf("06", index),
              make,
              model,
              model_year: 2015 + (index % 10),
              km: 50_000 + index,
              acquired_on: today,
              purchase_price: 50_000_000,
              list_price: 56_000_000,
            });
          }
        },
      },
    });
    trip.call("sample.load");
    const { data, fleet } = trip.engine();
    const { db } = data;
    const now = data.now();
    const stamp = "2, ?, ?";
    const contract = db.prepare(
      `INSERT INTO trip_rental_contract (id, version, created_at, updated_at, code, code_key, account_id,
         vehicle_id, search, kind, renter_is_consumer, cover_kind, status, starts_at, ends_at, km_limit_mode, price_json, total, share_json)
       VALUES (?, ${stamp}, ?, ?, ?, ?, ?, 'short', 1, 'kasko', ?, ?, ?, 'unlimited', '{}', 500000, ?)`
    );
    const line = db.prepare(
      `INSERT INTO trip_rental_line (id, version, created_at, updated_at, contract_id, vehicle_id,
         starts_at, ends_at, status) VALUES (?, ${stamp}, ?, ?, ?, ?, ?)`
    );
    // Not one renter was ever given a copy: Bugün still reads those of the rentals not closed yet.
    const slip = db.prepare(
      `INSERT INTO trip_handover (id, version, created_at, updated_at, line_id, kind, at, km, fuel_eighths)
       VALUES (?, ${stamp}, ?, ?, ?, 1000, 8)`
    );
    const dayAt = (offset: number): string =>
      new Date(Date.parse(`${DAY}T10:00:00Z`) + offset * 86_400_000)
        .toISOString()
        .slice(0, 16);
    // Each vehicle's rentals one after the other, a day each: most behind, two months ahead.
    const per = Math.ceil(CONTRACTS / VEHICLES);
    const charge = db.prepare(
      `INSERT INTO trip_chargeback (id, version, created_at, updated_at, kind, vehicle_id, occurred_at,
         amount, fee_amount, source, source_hash, line_id, status, charged_on, place, search)
       VALUES (?, ${stamp}, ?, ?, ?, 4850, 1000, 'file', ?, ?, ?, ?, 'Kurtköy – Gebze', 'kurtkoy gebze')`
    );
    const debt = db.prepare(
      `INSERT INTO party_movement (id, version, created_at, updated_at, account_id, date, due_date, kind,
         side, amount, currency, rate, amount_base, source_type, source_id, reference, origin)
       VALUES (?, ${stamp}, ?, ?, ?, 'charge', 'debit', ?, 'TRY', 1000000, ?, ?, ?, ?, 'post')`
    );
    // The last month's charges are not paid yet.
    const open = db.prepare(
      `INSERT INTO party_open_item (movement_id, account_id, currency, open_amount, side, date, due_date, kind)
       VALUES (?, ?, 'TRY', ?, 'debit', ?, ?, 'charge')`
    );
    const perContract = Math.ceil(CHARGES / CONTRACTS);
    db.exec("BEGIN");
    for (let index = 0; index < CONTRACTS; index += 1) {
      const offset = (index % per) - (per - 60);
      const id = newId();
      const vehicleId = (vehicles[Math.floor(index / per)] as Row).id;
      const [from, to] = [dayAt(offset), dayAt(offset + 1)];
      contract.run(
        id,
        now,
        now,
        `K${String(index)}`,
        `K${String(index)}`,
        (customers[index % CUSTOMERS] as Row).id,
        vehicleId,
        `k${String(index)}`,
        offset < 0 ? "closed" : "open",
        from,
        to,
        // One in fifty was given another vehicle on its last day, with half of its rent.
        JSON.stringify(
          offset < 0 && index % 50 === 0
            ? [-208_333, 208_333].map((amount) => ({
                on: to.slice(0, 10),
                vehicle:
                  amount < 0
                    ? vehicleId
                    : (
                        vehicles[
                          (Math.floor(index / per) + 1) % VEHICLES
                        ] as Row
                      ).id,
                amount,
              }))
            : []
        )
      );
      const lineId = crypto.randomUUID();
      const account = (customers[index % CUSTOMERS] as Row).id;
      line.run(
        lineId,
        now,
        now,
        id,
        vehicleId,
        from,
        to,
        offset < -1 ? "returned" : offset < 0 ? "out" : "reserved"
      );
      if (offset <= 0)
        slip.run(crypto.randomUUID(), now, now, lineId, "out", from);
      if (offset < -1)
        slip.run(crypto.randomUUID(), now, now, lineId, "in", to);
      const owe = (type: string, source: string, amount: number): void => {
        const movement = crypto.randomUUID();
        debt.run(
          movement,
          now,
          now,
          account,
          from.slice(0, 10),
          from.slice(0, 10),
          amount,
          amount,
          type,
          source,
          `K${String(index)}`
        );
        if (type === "trip.chargeback" && offset > -60)
          open.run(
            movement,
            account,
            amount,
            from.slice(0, 10),
            from.slice(0, 10)
          );
      };
      if (offset < 0) owe("trip.rental_contract", id, 500_000);
      for (let toll = 0; toll < perContract; toll += 1) {
        const chargeId = crypto.randomUUID();
        charge.run(
          chargeId,
          now,
          now,
          toll % 5 === 4 ? "traffic_fine" : "toll",
          vehicleId,
          `${from.slice(0, 11)}${String(11 + toll)}:15`,
          `H${String(index)}-${String(toll)}`,
          lineId,
          offset < -30 ? "charged" : "matched",
          offset < -30 ? from.slice(0, 10) : null
        );
        if (offset < -30) owe("trip.chargeback", chargeId, 5_850);
      }
    }
    db.exec("COMMIT");
    say(`written in ${((performance.now() - started) / 1_000).toFixed(0)} s`);

    const month = { startsAt: dayAt(0), endsAt: dayAt(31) };
    const read =
      (channel: string, input: object = {}) =>
      (): unknown =>
        trip.call(channel, input);
    const clio = (vehicles[7] as Row).id;
    const report =
      (id: string, filters: object = {}) =>
      (): unknown =>
        trip.call("dashboard.report.page", { id, request: { filters } });
    const grid = { from: dayAt(0).slice(0, 10), days: 31 };
    const limits: readonly Limit[] = [
      [
        "search, a plate",
        150,
        read("shell.search", { text: plateOf("06", 12) }),
      ],
      ["search, a name", 150, read("shell.search", { text: "çınar demir" })],
      ["search, a phone", 150, read("shell.search", { text: "05330001234" })],
      ["search, a city's plates", 150, read("shell.search", { text: "34" })],
      ["search, a model", 150, read("shell.search", { text: "passat" })],
      [
        "calendar, 31 days of every class",
        300,
        () => classes.map((one) => fleet.planOf(one.id, month)),
      ],
      ["vehicles", 300, read("vehicles.vehicle:list", { limit: 100 })],
      ["stock", 300, read("stock.vehicle:list", { limit: 100 })],
      [
        "stock, searched",
        300,
        read("stock.vehicle:list", {
          search: "passat 2021",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      ["customers", 300, read("party.account:list", { limit: 100 })],
      ["a vehicle", 100, () => trip.get("vehicles.vehicle", clio)],
      ["today", 1_000, read("dashboard.today")],
      ["calendar page", 300, read("rental.availability.grid", grid)],
      [
        "rentals out",
        300,
        read("rental.contract:list", {
          filters: { state: ["open", "overdue"] },
          limit: 100,
        }),
      ],
      [
        "rentals whose copy was not given",
        300,
        read("rental.contract:list", {
          filters: { "copy-missing": true },
          sort: { field: "ends_at", direction: "asc" },
          limit: 100,
        }),
      ],
      [
        "rentals, searched",
        300,
        read("rental.contract:list", {
          search: "K99",
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "rentals of a city's plates",
        300,
        read("rental.contract:list", {
          search: "34",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "rentals of a plate",
        300,
        read("rental.contract:list", {
          search: "34 aa",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "rentals of a name",
        300,
        read("rental.contract:list", {
          search: "çınar demir",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "rentals of a model",
        300,
        read("rental.contract:list", {
          search: "clio",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "charges to pass on, a city's plates",
        300,
        read("charges.chargeback:list", {
          filters: { state: ["matched"] },
          search: "34",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "charges of a city's plates",
        300,
        read("charges.chargeback:list", {
          search: "34",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "charges of a name",
        300,
        read("charges.chargeback:list", {
          search: "çınar demir",
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        }),
      ],
      [
        "charges to pass on",
        300,
        read("charges.chargeback:list", {
          filters: { state: ["matched"] },
          limit: 100,
        }),
      ],
      ["charges", 300, read("charges.chargeback:list", { limit: 100 })],
      ["a vehicle's profit", 300, read("vehicles.profit", { vehicle: clio })],
      ["stock report", 1_000, report("stock")],
      [
        "occupancy, a year",
        1_000,
        report("occupancy", {
          period: { from: "2026-01-01", to: "2026-12-31" },
        }),
      ],
      [
        "profit, a month",
        1_000,
        report("vehicle-profit", {
          period: { from: "2026-12-01", to: "2026-12-31" },
        }),
      ],
      [
        "profit, a year",
        1_000,
        report("vehicle-profit", {
          period: { from: "2026-01-01", to: "2026-12-31" },
        }),
      ],
      [
        "income, a month",
        1_000,
        report("rental-income", {
          period: { from: "2026-12-01", to: "2026-12-31" },
        }),
      ],
      // All 100,000 contracts and their charges, row by row.
      [
        "income, a year",
        3_000,
        report("rental-income", {
          period: { from: "2026-01-01", to: "2026-12-31" },
        }),
      ],
      [
        "charges report, a month",
        1_000,
        report("charges", { period: { from: "2026-12-01", to: "2026-12-31" } }),
      ],
      [
        "charges report, a year",
        1_000,
        report("charges", { period: { from: "2026-01-01", to: "2026-12-31" } }),
      ],
    ];
    const slow = slowOf(limits);
    let tolls = { created: 0, matched: 0 };
    const read10k = workOf(() => {
      tolls = trip.call<{ created: number; matched: number }>(
        "charges.import",
        {
          file: "toll",
          headers: ["Plaka", "Geçiş tarihi", "Giriş", "Çıkış", "Tutar"],
          rows: Array.from({ length: TOLLS }, (_, index) => [
            (vehicles[index % VEHICLES] as Row)["plate"],
            `${dayAt(-2 - (index % 28))
              .slice(0, 10)
              .split("-")
              .reverse()
              .join(
                "."
              )} ${String(10 + (index % 12))}:${String(index % 60).padStart(2, "0")}:${String(Math.floor(index / 60) % 60).padStart(2, "0")}`,
            "Kurtköy",
            "Gebze",
            "48,50",
          ]),
        }
      );
    });
    say(
      `${JSON.stringify(tolls)} of ${String(TOLLS)}: ${read10k.toFixed(0)} ms`
    );
    expect(read10k).toBeLessThan(10_000);
    started = performance.now();
    trip.answer("party.account:import-commit", {
      fileName: "musteri.xlsx",
      rows: Array.from({ length: IMPORTED }, (_, index) => [
        `Yeni ${NAMES[index % 7] ?? ""} ${String(index)}`,
        `0542${String(index).padStart(7, "0")}`,
      ]),
      mapping: { name: 0, phone: 1 },
    });
    const taken = performance.now() - started;
    say(`${String(IMPORTED)} customers imported: ${taken.toFixed(0)} ms`);
    expect(trip.list("party.account", { search: "yeni" }).total).toBe(IMPORTED);

    // Five years of a till, and what is asked of it: every filter and order of every list, the
    // reports row by row, the day end of a till counted each day and of one never counted.
    started = performance.now();
    const { today } = fillTill(trip);
    say(
      `till written in ${((performance.now() - started) / 1_000).toFixed(0)} s`
    );
    const year = { period: { from: "2026-01-01", to: "2026-12-31" } };
    const everyYear = { period: { from: "2020-01-01", to: "2026-12-31" } };
    const named = { search: "çınar demir" };
    const account = String((customers[7] as Row)["name"]);
    const dayEnd = (which: string): Limit[] => [
      [`day end, ${which}`, LIST_MS, read("treasury.session.read")],
      [
        `days counted, ${which}`,
        LIST_MS,
        read("treasury.session.list", { closed: true, limit: 50 }),
      ],
      [
        `days counted, ${which}, searched`,
        LIST_MS,
        read("treasury.session.list", {
          closed: true,
          search: "12.2025",
          limit: 50,
        }),
      ],
    ];
    const rowByRow = (
      id: string,
      filters: object = {},
      limit = 1_000
    ): Limit => [
      `report, row by row: ${id} ${JSON.stringify(filters)}`,
      limit,
      () =>
        trip.call("dashboard.report.page", {
          id,
          request: { filters, grouping: null },
        }),
    ];
    const longRenter = customers[11] as Row;
    expect(yearsOfMonths(trip, longRenter, vehicles[11] as Row)).toBe(60);
    slow.push(
      ...slowOf([
        ...everyList(trip),
        // Read again after every save.
        ["the bottom bar", LIST_MS, read("dashboard.bar")],
        [
          "a customer's whole account",
          LIST_MS,
          read("party.account.statement", {
            customer: (customers[7] as Row).id,
          }),
        ],
        // Each month asks for its rental, among all of them.
        [
          "the account of a long rental's customer",
          LIST_MS,
          read("party.account.statement", { customer: longRenter.id }),
        ],
        ...[
          "billing.payment",
          "billing.invoice",
          "billing.deposit",
          "deals.deal",
        ].map((channel): Limit => [
          `${channel}, a name`,
          LIST_MS,
          () =>
            trip.list(channel, {
              ...named,
              limit: 100,
              countLimit: LIST_COUNT_LIMIT,
            }),
        ]),
        ...["billing.payment", "billing.invoice", "charges.chargeback"].map(
          (channel): Limit => [
            `${channel}, a later page`,
            LIST_MS,
            () => trip.list(channel, { limit: 100, cursor: "5000" }),
          ]
        ),
        ...["state", "kind", "vehicle"].map((grouping): Limit => [
          `charges report, a year by ${grouping}`,
          1_000,
          () =>
            trip.call("dashboard.report.page", {
              id: "charges",
              request: { filters: year, grouping },
            }),
        ]),
        ...["vehicle", "month", "item"].map((grouping): Limit => [
          `profit, a year by ${grouping}`,
          1_000,
          () =>
            trip.call("dashboard.report.page", {
              id: "vehicle-profit",
              request: { filters: year, grouping },
            }),
        ]),
        rowByRow("charges", year),
        ...["Eşleşmeyen", "Yansıtılacak", "Tahsil edildi"].map((state) =>
          rowByRow("charges", { ...year, state })
        ),
        ...["Trafik cezası", "Hasar"].map((kind) =>
          rowByRow("charges", { ...year, charge_kind: kind })
        ),
        rowByRow("vehicle-profit", year),
        rowByRow("rental-income", year, 3_000),
        rowByRow("rental-income", { ...year, has_reason: true }, 3_000),
        rowByRow("rental-income", { ...year, item: "İptal bedeli" }, 3_000),
        rowByRow("cash-day", year),
        rowByRow("cash-day", everyYear),
        rowByRow("cash-day", { ...year, account }),
        rowByRow("cash-day", { ...everyYear, account }),
        rowByRow("cash-day", { ...everyYear, account: "yokböylebiri" }),
        rowByRow("cash-day", { ...everyYear, method: "cheque" }),
        rowByRow("vehicle-expenses", everyYear),
        rowByRow("vehicle-expenses", { ...everyYear, expense_kind: "Lastik" }),
        rowByRow("vehicle-expenses", { ...everyYear, expense_kind: "Noter" }),
        rowByRow("sales", everyYear),
        rowByRow("sales", { ...everyYear, is_below: true }),
        rowByRow("sales", { ...everyYear, ownership: "Konsinye" }),
        rowByRow("occupancy", year),
        rowByRow("deposits"),
        rowByRow("deposits", { is_held: true }),
        rowByRow("deposits", { state: "Kesildi" }),
        rowByRow("wanted"),
        rowByRow("stock"),
        rowByRow("stock", { is_aging: true }),
        rowByRow("debtors"),
        rowByRow("debtors", { search: account }),
        rowByRow("vehicle-documents", { document: "Kasko" }),
        ...dayEnd("a till counted each day"),
      ])
    );
    neverCounted(trip, today);
    slow.push(...slowOf(dayEnd("a till never counted")));
    expect(slow).toEqual([]);
  },
  3_600_000
);
