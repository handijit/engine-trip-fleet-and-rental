// S12, its half without the till: 300 vehicles, 100,000 contracts and 20,000 cards of stock. Run by
// hand (`VOLUME=1 npx vitest run volume`); its figures are kept in docs/PROGRESS.md. The tolls and
// fines (500,000 of them, and their file of 10,000 lines) come with the module that keeps them.
import { performance } from "node:perf_hooks";

import { expect, it } from "vitest";

import { DAY, openTrip } from "../support/trip";
import type { Row } from "../support/trip";

const VEHICLES = 300;
const CONTRACTS = Number(process.env["VOLUME_CONTRACTS"] ?? 100_000);
const STOCK = Number(process.env["VOLUME_STOCK"] ?? 20_000);
const CUSTOMERS = Number(process.env["VOLUME_CUSTOMERS"] ?? 5_000);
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
const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

it.runIf(process.env["VOLUME"] === "1")(
  "answers the search, the lists, the calendar and the reports of a large file in time",
  () => {
    const [classes, vehicles, customers]: [Row[], Row[], Row[]] = [[], [], []];
    let started = performance.now();
    const trip = openTrip({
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
         kind, renter_is_consumer, cover_kind, status, starts_at, ends_at, km_limit_mode, price_json, total)
       VALUES (?, ${stamp}, ?, ?, ?, 'short', 1, 'kasko', ?, ?, ?, 'unlimited', '{}', 500000)`
    );
    const line = db.prepare(
      `INSERT INTO trip_rental_line (id, version, created_at, updated_at, contract_id, vehicle_id,
         starts_at, ends_at, status) VALUES (?, ${stamp}, ?, ?, ?, ?, ?)`
    );
    const dayAt = (offset: number): string =>
      new Date(Date.parse(`${DAY}T10:00:00Z`) + offset * 86_400_000)
        .toISOString()
        .slice(0, 16);
    // Each vehicle's rentals one after the other, a day each: most behind, two months ahead.
    const per = Math.ceil(CONTRACTS / VEHICLES);
    db.exec("BEGIN");
    for (let index = 0; index < CONTRACTS; index += 1) {
      const offset = (index % per) - (per - 60);
      const id = crypto.randomUUID();
      const [from, to] = [dayAt(offset), dayAt(offset + 1)];
      contract.run(
        id,
        now,
        now,
        `K${String(index)}`,
        `K${String(index)}`,
        (customers[index % CUSTOMERS] as Row).id,
        offset < 0 ? "closed" : "open",
        from,
        to
      );
      line.run(
        crypto.randomUUID(),
        now,
        now,
        id,
        (vehicles[Math.floor(index / per)] as Row).id,
        from,
        to,
        offset < -1 ? "returned" : offset < 0 ? "out" : "reserved"
      );
    }
    db.exec("COMMIT");
    say(`written in ${((performance.now() - started) / 1_000).toFixed(0)} s`);

    const month = { startsAt: dayAt(0), endsAt: dayAt(31) };
    const read =
      (channel: string, input: object = {}) =>
      (): unknown =>
        trip.call(channel, input);
    const clio = (vehicles[7] as Row).id;
    const limits: readonly [string, number, () => unknown][] = [
      [
        "search, a plate",
        150,
        read("shell.search", { text: plateOf("06", 12) }),
      ],
      ["search, a name", 150, read("shell.search", { text: "çınar demir" })],
      ["search, a phone", 150, read("shell.search", { text: "05330001234" })],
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
        read("stock.vehicle:list", { search: "passat 2021", limit: 100 }),
      ],
      ["customers", 300, read("party.account:list", { limit: 100 })],
      ["a vehicle", 100, () => trip.get("vehicles.vehicle", clio)],
      ["today", 1_000, read("dashboard.today")],
      [
        "stock report",
        2_000,
        read("dashboard.report.page", { id: "stock", request: {} }),
      ],
    ];
    const slow = limits.filter(([name, limit, run]) => {
      const times = [0, 1, 2].map(() => {
        const at = performance.now();
        run();
        return performance.now() - at;
      });
      // The first read also fills the page cache: it is printed, the middle one is held to the limit.
      const middle = [...times].sort((a, b) => a - b)[1] as number;
      say(
        `${name}: ${times.map((time) => time.toFixed(1)).join(" / ")} ms (${String(limit)})`
      );
      return middle > limit;
    });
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
    expect(slow.map(([name]) => name)).toEqual([]);
  },
  3_600_000
);
