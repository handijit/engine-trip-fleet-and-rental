import { randomUUID } from "node:crypto";

import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import {
  addMinutes,
  checkAvailability,
  classFree,
  freeVehicles,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripWorld } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";
import { createTestWorld } from "@handijitcom/engine-trip-fleet-and-rental/testing";
import type { TestWorld } from "@handijitcom/engine-trip-fleet-and-rental/testing";
import { describe, expect, it } from "vitest";

type World = {
  readonly host: TestWorld;
  readonly engine: TripWorld;
  readonly clock: { now: number };
  readonly customers: string[];
  readonly classId: string;
};
type Id = { readonly id: string };
type Versioned = Id & { readonly version: number };

const START = Date.parse("2026-11-02T09:00:00Z");
const DAY_MS = 86_400_000;
const PLATES = ["34 AB 100", "34 AB 200", "34 AB 300"];

const setup = (): World => {
  const clock = { now: START };
  let engine: TripWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now++,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  const save = (channel: string, values: object): string =>
    host.call<Id>(`${channel}:save`, values).id;
  const classId = save("rates.vehicle-class", { code: "EKO", name: "Ekonomi" });
  for (const n of [1, 2, 3])
    save("vehicles.vehicle", {
      plate: `34 KRL ${String(100 + n)}`,
      make: "Renault",
      model: "Clio",
      vehicle_class: classId,
      km: 10_000 * n,
    });
  return {
    host,
    engine: engine as TripWorld,
    clock,
    classId,
    customers: ["Ayşe", "Veli", "Can", "Ece"].map((name, index) =>
      save("party.account", {
        name,
        phone: `0532 111 22 3${String(index)}`,
        opening_balance: index * 10_000,
      })
    ),
  };
};

const pick = <T>(rows: readonly T[], draw: number): T =>
  rows[Math.floor(draw * rows.length)] as T;

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();

/** Asks for an operation; a refusal is an answer, a fault breaks the world. */
const ask = ({ host }: World, channel: string, input: unknown): unknown => {
  const answer = host.answer<{ ok: boolean; code?: string }>(channel, input);
  if (answer.ok) done.add(channel);
  return answer.ok ? "ok" : answer.code;
};
const all = <R>({ engine }: World, sql: string, ...params: string[]): R[] =>
  engine.data.db.prepare(sql).all(...params) as R[];

const vehicles = (world: World): Versioned[] =>
  all(
    world,
    "SELECT id, version FROM trip_vehicle WHERE deleted_at IS NULL ORDER BY id"
  );
const stock = (world: World): (Versioned & { ownership: string })[] =>
  all(
    world,
    "SELECT id, version, ownership FROM trip_stock_vehicle WHERE deleted_at IS NULL ORDER BY id"
  );
/** A range of whole hours from now on. */
const range = (world: World, start: number, length: number) => {
  const now = `${world.engine.wallNow().slice(0, 13)}:00`;
  const startsAt = addMinutes(now, 60 * (1 + Math.floor(start * 240)));
  return {
    startsAt,
    endsAt: addMinutes(startsAt, 60 * (6 + Math.floor(length * 120))),
  };
};
const insert = (world: World, table: string, values: object): void => {
  const at = world.engine.data.now();
  const row = { id: randomUUID(), created_at: at, updated_at: at, ...values };
  world.engine.data.db
    .prepare(
      `INSERT INTO ${table} (${Object.keys(row).join(", ")})
       VALUES (${Object.keys(row)
         .map(() => "?")
         .join(", ")})`
    )
    .run(...(Object.values(row) as string[]));
};

const STEPS: Readonly<
  Record<string, (world: World, draws: readonly number[]) => unknown>
> = {
  /** A booking as the rental module will write it: only when the rules say it is free. */
  book: (world, [start = 0, length = 0, which = 0, named = 0, who = 0]) => {
    const asked = range(world, start, length);
    const plan = world.engine.fleet.planOf(world.classId, asked);
    const free = freeVehicles(asked, plan);
    const vehicleId = named > 0.4 ? pick(vehicles(world), which).id : null;
    const answer = checkAvailability({ ...asked, vehicleId }, plan);
    if (!answer.isFree) return answer.reason;
    done.add("booked");
    if (vehicleId === null) {
      insert(world, "trip_reservation", {
        code: randomUUID(),
        code_key: randomUUID(),
        contact_name: "Veli",
        class_id: world.classId,
        pickup_at: asked.startsAt,
        return_at: asked.endsAt,
        channel: "phone",
        status: "confirmed",
      });
      return "class";
    }
    if (!free.includes(vehicleId)) return "the rules disagree";
    const contract = randomUUID();
    const isConsumer = who > 0.5 ? 1 : 0;
    insert(world, "trip_rental_contract", {
      id: contract,
      code: contract,
      code_key: contract,
      account_id: pick(world.customers, who),
      kind: "short",
      renter_is_consumer: isConsumer,
      cover_kind: "kasko",
      cover_deductible: isConsumer === 1 ? 0 : 500_000,
      status: "open",
      starts_at: asked.startsAt,
      ends_at: asked.endsAt,
      km_limit_mode: "unlimited",
      price_json: "{}",
      total: 0,
    });
    insert(world, "trip_rental_line", {
      contract_id: contract,
      vehicle_id: vehicleId,
      starts_at: asked.startsAt,
      ends_at: asked.endsAt,
      status: "reserved",
    });
    return "plate";
  },
  send: (world, [which = 0, length = 0]) =>
    ask(world, "upkeep.send", {
      vehicle: pick(vehicles(world), which).id,
      note: "Bakım",
      until: range(world, 0, length).endsAt,
    }),
  back: (world, [which = 0]) =>
    ask(world, "upkeep.back", { vehicle: pick(vehicles(world), which).id }),
  km: (world, [which = 0, value = 0]) =>
    ask(world, "vehicles.meter.record", {
      vehicle: pick(vehicles(world), which).id,
      km: Math.floor(value * 60_000),
    }),
  confirm: (world, [which = 0]) => {
    const flagged = all<Id>(
      world,
      "SELECT id FROM asset_meter_reading WHERE flag IS NOT NULL AND confirmed_by IS NULL ORDER BY id"
    );
    return flagged.length === 0
      ? "none"
      : ask(world, "vehicles.meter.confirm", {
          reading: pick(flagged, which).id,
        });
  },
  card: (world, [which = 0, value = 0]) => {
    const { id, version } = pick(vehicles(world), which);
    return ask(world, "vehicles.vehicle:save", {
      id,
      version,
      km: Math.floor(value * 90_000),
    });
  },
  spend: (world, [which = 0, amount = 0, who = 0]) =>
    ask(world, "vehicles.expense:save", {
      vehicle: pick(vehicles(world), which).id,
      expense_kind: "repair",
      spent_on: "2026-11-02",
      amount: 1 + Math.floor(amount * 90_000),
      vat_amount: Math.floor(who * 5_000),
      supplier: who > 0.3 ? pick(world.customers, who) : null,
    }),
  unspend: (world, [which = 0]) => {
    const rows = all<Id>(
      world,
      "SELECT id FROM trip_vehicle_expense ORDER BY id"
    );
    return rows.length === 0
      ? "none"
      : ask(world, "vehicles.expense.reverse", {
          expense: pick(rows, which).id,
        });
  },
  intake: (world, [which = 0, kind = 0, who = 0, other = 0, share = 0]) => {
    const ownership = pick(["own", "partnership", "consignment"], kind);
    return ask(world, "stock.vehicle:save", {
      plate: pick([...PLATES, "34 KRL 101"], which),
      make: "Fiat",
      model: "Egea",
      acquired_on: "2026-11-02",
      ownership,
      ...(ownership === "consignment"
        ? { consignor: pick(world.customers, who), consignor_price: 9_000_000 }
        : {
            purchase_price: 1 + Math.floor(share * 50_000_000),
            seller: other > 0.3 ? pick(world.customers, other) : null,
          }),
      ...(ownership === "partnership"
        ? {
            shares: [
              {
                partner: pick(world.customers, who),
                share: 1 + Math.floor(share * 6_000),
              },
              {
                partner: pick(world.customers, other),
                share: 1 + Math.floor(kind * 6_000),
              },
            ],
          }
        : {}),
    });
  },
  reprice: (world, [which = 0, amount = 0, who = 0]) => {
    const rows = stock(world);
    if (rows.length === 0) return "none";
    const { id, version, ownership } = pick(rows, which);
    return ask(world, "stock.vehicle:save", {
      id,
      version,
      ...(ownership === "consignment"
        ? { consignor_price: 1 + Math.floor(amount * 9_000_000) }
        : {
            purchase_price: 1 + Math.floor(amount * 9_000_000),
            seller: who > 0.5 ? pick(world.customers, who) : null,
          }),
    });
  },
  goBack: (world, [which = 0]) => {
    const rows = stock(world);
    return rows.length === 0
      ? "none"
      : ask(world, "stock.returnToOwner", {
          vehicle: pick(rows, which).id,
          day: "2026-11-02",
        });
  },
  drop: (world, [which = 0]) => {
    const rows = stock(world);
    if (rows.length === 0) return "none";
    const { id, version } = pick(rows, which);
    return ask(world, "stock.vehicle:remove", { id, version });
  },
  prices: (world, [amount = 0]) => {
    const { draft } = world.host.call<{ draft: { version: number } | null }>(
      "rates.tariff.read"
    );
    return ask(world, "rates.tariff.save", {
      effectiveFrom: "2026-11-02",
      version: draft?.version ?? null,
      lines: [
        {
          classId: world.classId,
          season: null,
          prices: [amount, amount * 0.9, amount * 0.8, null, amount * 0.7].map(
            (price) => (price === null ? null : 1 + Math.floor(price * 1e6))
          ),
          weekend: Math.floor(amount * 1_000),
        },
      ],
    });
  },
  merge: (world, [keep = 0, going = 0]) => {
    if (world.customers.length < 3) return "few";
    const [kept, merged] = [
      pick(world.customers, keep),
      pick(world.customers, going),
    ];
    const { version } = world.host.call<Versioned>("party.account:get", merged);
    const answer = ask(world, "party.duplicates.merge", {
      keep: kept,
      merge: merged,
      version,
    });
    if (answer === "ok")
      world.customers.splice(world.customers.indexOf(merged), 1);
    return answer;
  },
  day: (world) => {
    world.clock.now += DAY_MS;
  },
};

const INVARIANTS: readonly Invariant<World>[] = [
  {
    // 1: a plate is booked once at a time, and the class is never sold twice.
    name: "no vehicle is with two renters",
    check: (world) => {
      const twice = all<Id>(
        world,
        `SELECT a.id AS id FROM trip_rental_line a JOIN trip_rental_line b
           ON b.vehicle_id = a.vehicle_id AND b.id > a.id
          AND b.starts_at < a.ends_at AND a.starts_at < b.ends_at`
      ).map(({ id }) => id);
      const whole = {
        startsAt: "2026-11-01T00:00",
        endsAt: "2027-06-01T00:00",
      };
      const plan = world.engine.fleet.planOf(world.classId, whole);
      // A vehicle sent to maintenance after the booking is the user's to settle.
      const inService = {
        ...plan,
        vehicles: plan.vehicles.map((one) => ({
          ...one,
          status: "available" as const,
        })),
      };
      const free = classFree(whole, inService);
      return free < 0 ? [...twice, `the class is ${String(free)}`] : twice;
    },
  },
  {
    // 3: the km on a card is the last reading that counts, and a doubted one never is.
    name: "a km that goes back does not count",
    check: (world) =>
      world.host
        .call<{ rows: { id: string; km: number | null; plate: string }[] }>(
          "vehicles.vehicle:list",
          { limit: 100 }
        )
        .rows.flatMap(({ id, km, plate }) => {
          const last = world.host
            .call<{ km: number; isTrusted: boolean; isVoided: boolean }[]>(
              "vehicles.meter.history",
              { vehicle: id }
            )
            .find((row) => row.isTrusted && !row.isVoided);
          return (last?.km ?? null) === km ? [] : [`${plate}: ${String(km)}`];
        }),
  },
  {
    // 6: a partnership's shares are the whole vehicle, and no other vehicle has any.
    name: "the shares are the whole",
    check: (world) =>
      all<Id & { total: number; ownership: string }>(
        world,
        `SELECT k.id, k.ownership, COALESCE((SELECT SUM(s.share_pct) FROM trip_stock_share s
            WHERE s.stock_vehicle_id = k.id AND s.deleted_at IS NULL), 0) AS total
         FROM trip_stock_vehicle k WHERE k.deleted_at IS NULL`
      )
        .filter(
          ({ ownership, total }) =>
            total !== (ownership === "partnership" ? 10_000 : 0)
        )
        .map(({ id, total }) => `${id}: ${String(total)}`),
  },
  {
    // 7: a vehicle has one card in the stock, whatever plate it was written with.
    name: "a vehicle is in the stock once",
    check: (world) =>
      all<{ object_id: string }>(
        world,
        `SELECT object_id FROM trip_stock_vehicle WHERE deleted_at IS NULL
           AND status IN ('in_stock', 'reserved') GROUP BY object_id HAVING COUNT(*) > 1`
      ).map((row) => row.object_id),
  },
  {
    // 8: what is owed for a purchase or an expense is one live row, equal to it.
    name: "a purchase is owed once",
    check: (world) => {
      const owed = all<{ id: string; account: string; amount: number }>(
        world,
        `SELECT id, seller_account_id AS account, purchase_price AS amount FROM trip_stock_vehicle
          WHERE deleted_at IS NULL AND seller_account_id IS NOT NULL
         UNION ALL
         SELECT e.id, e.supplier_account_id, e.amount + e.vat_amount FROM trip_vehicle_expense e
          WHERE e.supplier_account_id IS NOT NULL AND e.reverses_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM trip_vehicle_expense r WHERE r.reverses_id = e.id)`
      );
      const live = all<{ id: string; account: string; amount: number }>(
        world,
        `SELECT * FROM (SELECT source_id AS id, account_id AS account,
            SUM(CASE side WHEN 'credit' THEN amount ELSE -amount END) AS amount
           FROM party_movement WHERE source_type IN ('trip.stock_vehicle', 'trip.vehicle_expense')
          GROUP BY source_id, account_id) WHERE amount <> 0`
      );
      const text = (rows: typeof owed): string[] =>
        rows.map((row) => `${row.id} ${row.account} ${String(row.amount)}`);
      const [asked, kept] = [new Set(text(owed)), new Set(text(live))];
      return [
        ...[...asked].filter((row) => !kept.has(row)),
        ...[...kept].filter((row) => !asked.has(row)),
      ];
    },
  },
  {
    // 9: the ledger, the balance the screens show and the statement are one.
    name: "the accounts add up",
    check: (world) =>
      world.customers.flatMap((customer) => {
        const { balance } = world.host.call<{ balance: number }>(
          "party.account.state",
          { customer }
        );
        const { closing } = world.host.call<{ closing: number }>(
          "party.account.statement",
          { customer }
        );
        const [row] = all<{ left: number }>(
          world,
          `SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END), 0) AS left
             FROM party_movement WHERE account_id = ?`,
          customer
        ) as [{ left: number }];
        return closing === balance && row.left === balance
          ? []
          : [`${customer}: ${String([balance, closing, row.left])}`];
      }),
  },
  {
    // 10: a consumer's contract has no deductible.
    name: "no consumer is asked for a deductible",
    check: (world) =>
      all<Id>(
        world,
        `SELECT id FROM trip_rental_contract WHERE cover_deductible > 0
           AND (renter_is_consumer = 1 OR cover_kind <> 'kasko')`
      ).map(({ id }) => id),
  },
];

const run = (steps: readonly WorldStep[], log?: (line: string) => void) =>
  runWorld<World>({
    steps,
    setup,
    exec: (world, step) =>
      (STEPS[step.op] as (typeof STEPS)[string])(world, step.draws),
    invariants: INVARIANTS,
    teardown: ({ host }) => {
      host.close();
    },
    ...(log === undefined ? {} : { log }),
  });

// S13 over what this version has: the fleet, the stock, the expenses, the accounts, the merges.
describe("S13: random worlds keep section 3.4's promises", () => {
  it("keeps every invariant over 200 seeds", () => {
    expect(
      checkWorlds({
        seeds: Array.from({ length: 200 }, (_, index) => index + 1),
        length: 40,
        ops: ["book", "book", "intake", "spend", ...Object.keys(STEPS)],
        run,
      })
    ).toEqual([]);
    expect([...done].sort()).toEqual([
      "booked",
      "party.duplicates.merge",
      "rates.tariff.save",
      "stock.returnToOwner",
      "stock.vehicle:remove",
      "stock.vehicle:save",
      "upkeep.back",
      "upkeep.send",
      "vehicles.expense.reverse",
      "vehicles.expense:save",
      "vehicles.meter.confirm",
      "vehicles.meter.record",
      "vehicles.vehicle:save",
    ]);
  }, 600_000);
});
