import { randomUUID } from "node:crypto";

import { addDays } from "@handijitcom/date";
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

import { DRIVER } from "../support/rental";

type Past = { readonly said: string; readonly rent: number };
type World = {
  readonly host: TestWorld;
  readonly engine: TripWorld;
  readonly clock: { now: number };
  readonly customers: string[];
  readonly classId: string;
  /** Drives every rental: a person whose card says all a contract asks. */
  readonly driver: string;
  /** What the reports said of each day once it was over. */
  readonly past: Map<string, Past>;
};
type Id = { readonly id: string };
type Versioned = Id & { readonly version: number };

const START = Date.parse("2026-11-02T09:00:00Z");
const FIRST_DAY = "2026-11-02";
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
  const { version } = host.call<Versioned>("core.company.get");
  host.call("core.company.save", {
    version,
    name: "Kaya Oto",
    legal_name: "Kaya Oto Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1 Kadıköy",
    phone: "0216 123 45 67",
  });
  host.call("core.settings.save", {
    key: "company.mersisNo",
    value: "0123456789000015",
  });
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
    past: new Map(),
    driver: save("party.account", {
      name: "Ali Sürücü",
      phone: "0532 999 00 11",
      ...DRIVER,
    }),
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

/** What a page reads and prints of a record: its table, its name in the input, its operations. */
const LOOKS = [
  [
    "trip_rental_contract",
    "contract",
    ["rental.contract.detail", "rental.return.compare", "rental.notice.text"],
    ["rental-contract", "pre-information"],
  ],
  ["trip_handover", "handover", [], ["handover-slip"]],
  [
    "trip_reservation",
    "reservation",
    ["rental.reservation.ending"],
    ["reservation-confirm"],
  ],
  ["trip_chargeback", "charge", [], ["driver-notice"]],
  [
    "commercialdocument_document",
    "invoice",
    ["billing.invoice.detail", "billing.invoice.eInvoice.check"],
    ["invoice"],
  ],
  ["trip_deposit", "deposit", ["billing.deposit.detail"], []],
  ["treasury_movement", "movement", ["billing.payment.detail"], ["payment"]],
  // Only money taken before its debt has this receipt.
  [
    "treasury_movement WHERE kind = 'down_payment'",
    "movement",
    [],
    ["down-payment"],
  ],
  [
    "party_account",
    "customer",
    ["party.account.state", "party.account.statement"],
    ["account-statement", "privacy-notice"],
  ],
  [
    "trip_vehicle",
    "vehicle",
    [
      "vehicles.profit",
      "vehicles.meter.history",
      "vehicles.damage.read",
      "upkeep.plan.list",
    ],
    ["vehicle-card", "plate-label"],
  ],
  [
    "trip_stock_vehicle",
    "vehicle",
    ["vehicles.profit", "stock.listing.text", "stock.interest.list"],
    ["price-card", "consignment-slip", "vehicle-card"],
  ],
  [
    "trip_deal",
    "deal",
    ["deals.detail", "deals.distribution.preview"],
    ["sale-protocol", "delivery-slip", "profit-statement"],
  ],
] as const;

const STEPS: Readonly<
  Record<string, (world: World, draws: readonly number[]) => unknown>
> = {
  /** A booking the rules' plan and the operation must answer alike. */
  book: (world, [start = 0, length = 0, which = 0, named = 0, who = 0]) => {
    const asked = range(world, start, length);
    const plan = world.engine.fleet.planOf(world.classId, asked);
    const free = freeVehicles(asked, plan);
    const vehicleId = named > 0.4 ? pick(vehicles(world), which).id : null;
    const { isFree } = checkAvailability({ ...asked, vehicleId }, plan);
    if (vehicleId !== null && isFree && !free.includes(vehicleId))
      return "the rules disagree";
    const answer =
      vehicleId === null
        ? ask(world, "rental.reservation:save", {
            contact_name: "Veli Can",
            phone: "0532 777 11 22",
            vehicle_class: world.classId,
            pickup_at: asked.startsAt,
            return_at: asked.endsAt,
            channel: "phone",
          })
        : ask(world, "rental.contract.save", {
            ...asked,
            customer: pick(world.customers, who),
            isConsumer: who > 0.5,
            coverKind: "kasko",
            coverDeductible: who > 0.5 ? 0 : 500_000,
            vehicle: vehicleId,
            kmLimitMode: "unlimited",
            total: 1 + Math.floor(length * 1_000_000),
            manualReason: "Anlaşma",
            drivers: [{ customer: world.driver }],
          });
    if (isFree !== (answer === "ok"))
      throw new Error(
        `the plan says ${String(isFree)}, the save ${String(answer)}`
      );
    return answer;
  },
  /** A contract's next step: given, brought back, its differences closed, itself closed. */
  step: (world, [which = 0, amount = 0, kind = 0, cancel = 0]) => {
    const rows = all<Id & { status: string; settled_at: string | null }>(
      world,
      "SELECT id, status, settled_at FROM trip_rental_contract WHERE status NOT IN ('closed', 'cancelled') ORDER BY id"
    );
    if (rows.length === 0) return "none";
    const { id, status, settled_at: settled } = pick(rows, which);
    const [km = 0] = all<{ km: number }>(
      world,
      `SELECT MAX(h.km) AS km FROM trip_handover h JOIN trip_rental_line l ON l.id = h.line_id
        WHERE l.contract_id = ?`,
      id
    ).map((row) => row.km);
    if (status === "draft")
      return cancel > 0.8
        ? ask(world, "rental.contract.cancel", {
            contract: id,
            reason: "Vazgeçti",
          })
        : ask(world, "rental.handover.out", {
            contract: id,
            km: Math.floor(30_000 + amount * 30_000),
            isKmSure: true,
            fuel: 8,
          });
    if (status === "open")
      return ask(world, "rental.handover.in", {
        contract: id,
        km: km + Math.floor(amount * 900) - 50,
        isKmSure: true,
        fuel: Math.floor(kind * 9),
      });
    return settled === null
      ? ask(world, "rental.return.close", {
          contract: id,
          items:
            kind > 0.4
              ? [
                  {
                    kind: pick(["fuel", "cleaning", "extra_km"], amount),
                    amount: 1 + Math.floor(kind * 90_000),
                  },
                ]
              : [],
        })
      : ask(world, "rental.return.close", {
          contract: id,
          deposit: {
            cut: kind > 0.7 ? Math.floor(amount * 90_000) : 0,
            isTold: true,
            giveBack: kind > 0.3,
          },
        });
  },
  swap: (world, [which = 0, other = 0]) => {
    const rows = all<Id>(
      world,
      "SELECT id FROM trip_rental_contract WHERE status = 'open' ORDER BY id"
    );
    return rows.length === 0
      ? "none"
      : ask(world, "rental.swap", {
          contract: pick(rows, which).id,
          vehicle: pick(vehicles(world), other).id,
          reason: "Arıza",
          from: { km: 61_000, fuel: 8, isKmSure: true },
          to: { km: 61_000, fuel: 8, isKmSure: true },
        });
  },
  /** A rental made longer, for the list's price or the user's own, over that day's or lower. */
  extend: (world, [which = 0, more = 0, price = 0]) => {
    const rows = all<Id & { ends_at: string; total: number }>(
      world,
      "SELECT id, ends_at, total FROM trip_rental_contract WHERE status = 'open' ORDER BY id"
    );
    if (rows.length === 0) return "none";
    const { id, ends_at: endsAt, total } = pick(rows, which);
    return ask(world, "rental.extend", {
      contract: id,
      endsAt: addMinutes(endsAt, 60 * (1 + Math.floor(more * 96))),
      total: 1 + Math.floor(total * (0.7 + price)),
      manualReason: "Uzadı",
    });
  },
  /** The rent cut for a rental that came back. */
  cut: (world, [which = 0, amount = 0]) => {
    const rows = all<Id & { total: number }>(
      world,
      "SELECT id, total FROM trip_rental_contract WHERE status = 'returned' ORDER BY id"
    );
    if (rows.length === 0) return "none";
    const { id, total } = pick(rows, which);
    return ask(world, "rental.return.close", {
      contract: id,
      rentCut: {
        amount: 1 + Math.floor(total * amount * 0.6),
        reason: "Erken iade",
      },
    });
  },
  /** Money taken for a rental or a sale, or a deposit held for it. */
  collect: (world, [which = 0, amount = 0, how = 0, what = 0]) => {
    const rows = all<Id & { type: string }>(
      world,
      `SELECT id, 'trip.rental_contract' AS type FROM trip_rental_contract
       UNION ALL SELECT id, 'trip.deal' FROM trip_deal ORDER BY id`
    );
    if (rows.length === 0) return "none";
    const { id, type } = pick(rows, which);
    const asked = {
      source: { type, id },
      amount: 1 + Math.floor(amount * 900_000),
    };
    return what > 0.3
      ? ask(world, "billing.collect", {
          ...asked,
          method: pick(["cash", "card", "wire_transfer"], how),
        })
      : ask(world, "billing.deposit.take", {
          ...asked,
          kind: pick(["cash", "transfer", "card_hold"], how),
          holdRef: "P1",
        });
  },
  uncollect: (world, [which = 0]) => {
    const rows = all<Id>(
      world,
      "SELECT id FROM treasury_movement WHERE reversal_of IS NULL AND kind IN ('collection', 'down_payment') ORDER BY id"
    );
    return rows.length === 0
      ? "none"
      : ask(world, "billing.collect.reverse", {
          movement: pick(rows, which).id,
          reason: "Yanlış",
        });
  },
  /** A deposit cut, given back, or its last step taken back. */
  deposit: (world, [which = 0, amount = 0, what = 0]) => {
    const rows = all<Id & { amount: number; kind: string }>(
      world,
      "SELECT id, amount, kind FROM trip_deposit ORDER BY id"
    );
    if (rows.length === 0) return "none";
    const { id, amount: held, kind } = pick(rows, which);
    if (what < 0.5)
      return ask(world, "billing.deposit.capture", {
        deposit: id,
        amount: 1 + Math.floor(amount * held * 1.2),
        reason: "Farklar",
        isTold: true,
      });
    return what < 0.8
      ? ask(
          world,
          kind === "card_hold"
            ? "billing.deposit.release"
            : "billing.deposit.refund",
          { deposit: id }
        )
      : ask(world, "billing.deposit.reverse", {
          deposit: id,
          reason: "Yanlış",
        });
  },
  /** The same toll file twice, then what it matched is charged or let go. */
  tolls: (world, [which = 0, minute = 0, what = 0]) => {
    const [plate] = all<{ code: string }>(
      world,
      "SELECT o.code AS code FROM trip_vehicle v JOIN asset_object o ON o.id = v.object_id WHERE v.id = ?",
      pick(vehicles(world), which).id
    ).map(({ code }) => code);
    const now = world.engine.wallNow();
    ask(world, "charges.import", {
      file: "toll",
      headers: ["Plaka", "Geçiş tarihi", "Giriş", "Çıkış", "Tutar"],
      rows: [
        [
          plate,
          `${now.slice(0, 11).replace("T", " ")}00:${String(10 + Math.floor(minute * 4))}:00`,
          "Kurtköy",
          "Gebze",
          "48,50",
        ],
      ],
    });
    const rows = all<Id>(
      world,
      "SELECT id FROM trip_chargeback WHERE status = 'matched' ORDER BY id"
    );
    if (rows.length === 0) return "none";
    return what < 0.5
      ? ask(world, "charges.charge", {
          charges: [pick(rows, minute).id],
          fee: 1_000,
        })
      : ask(world, "charges.waive", {
          charges: [pick(rows, minute).id],
          reason: "Bizden",
        });
  },
  sell: (world, [which = 0, amount = 0, who = 0]) => {
    const rows = stock(world);
    return rows.length === 0
      ? "none"
      : ask(world, "deals.deal:save", {
          vehicle: pick(rows, which).id,
          buyer: pick(world.customers, who),
          price: 1 + Math.floor(amount * 60_000_000),
        });
  },
  /** A sale delivered, taken back or cancelled. */
  deliver: (world, [which = 0, what = 0]) => {
    const rows = all<Id & { stock_vehicle_id: string; stage: string }>(
      world,
      "SELECT id, stock_vehicle_id, stage FROM trip_deal WHERE stage <> 'cancelled' ORDER BY id"
    );
    if (rows.length === 0) return "none";
    const { id, stage, stock_vehicle_id: vehicle } = pick(rows, which);
    if (stage === "delivered")
      return ask(world, "deals.deliver.reverse", {
        deal: id,
        reason: "Yanlış",
      });
    if (what > 0.8)
      return ask(world, "deals.cancel", { deal: id, reason: "Vazgeçti" });
    const day = world.engine.clock.today();
    for (const category of ["Ruhsat", "Fotoğraf", "Ekspertiz raporu"])
      insert(world, "attachment_document", {
        entity_type: "trip.stock_vehicle",
        entity_id: vehicle,
        category,
        title: category,
        file_name: "belge.pdf",
        issued_on: day,
      });
    return ask(world, "deals.deliver", { deal: id, day, notaryOn: day });
  },
  undo: ({ engine, past }) => {
    if (engine.undo.peek() === null) return "none";
    try {
      engine.undo.undo();
      past.clear();
      done.add("undo");
      return "ok";
    } catch (error) {
      return (error as { code?: string }).code;
    }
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
  /** One more vehicle in the fleet: the days behind did without it. */
  join: (world, [which = 0]) =>
    ask(world, "vehicles.vehicle:save", {
      plate: `34 YNI ${String(100 + Math.floor(which * 20))}`,
      make: "Dacia",
      model: "Sandero",
      vehicle_class: world.classId,
    }),
  spend: (world, [which = 0, amount = 0, who = 0]) =>
    ask(world, "vehicles.expense:save", {
      vehicle: pick(vehicles(world), which).id,
      expense_kind: "repair",
      spent_on: world.engine.clock.today(),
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
      acquired_on: world.engine.clock.today(),
      ownership,
      ...(ownership === "consignment"
        ? { consignor: pick(world.customers, who), consignor_price: 9_000_000 }
        : {
            purchase_price: 1 + Math.floor(share * 50_000_000),
            purchase_document: "notary",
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
          day: world.engine.clock.today(),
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
  /** The till is counted, on any day, whatever it holds: a count is never refused. */
  count: (world, [off = 0]) => {
    const { tills } = world.host.call<{
      tills: {
        summary: { session: Id; expected: number };
        comparisons: { label: string; expected: number }[];
      }[];
    }>("treasury.session.read");
    const answer = ask(world, "treasury.session.close", {
      counts: tills.map(({ comparisons, summary }) => ({
        sessionId: summary.session.id,
        counted: Math.max(0, summary.expected + Math.floor(off * 3) * 500),
        note: "Sayıldı",
        comparisons: comparisons.map((line) => ({
          ...line,
          reported: line.expected,
        })),
      })),
    });
    if (answer !== "ok") throw new Error(`the count says ${String(answer)}`);
    return answer;
  },
  /** An invoice written, issued, cancelled, returned or let go of; the draft stands on its records. */
  invoice: (world, [which = 0, what = 0]) => {
    const { rows } = world.host.call<{ rows: Versioned[] }>(
      "billing.invoice:list",
      { limit: 100 }
    );
    if (rows.length === 0 || what < 0.3) {
      const sources = all<Id & { type: string }>(
        world,
        `SELECT id, 'trip.rental_contract' AS type FROM trip_rental_contract
         UNION ALL SELECT id, 'trip.deal' FROM trip_deal ORDER BY id`
      );
      return sources.length === 0
        ? "none"
        : ask(world, "billing.invoice.draft", { source: pick(sources, which) });
    }
    const { id, version } = pick(rows, which);
    if (what < 0.6)
      return ask(world, "billing.invoice.issue", { invoice: id, version });
    if (what < 0.75)
      return ask(world, "billing.invoice.cancel", {
        invoice: id,
        reason: "Yanlış",
      });
    return what < 0.9
      ? ask(world, "billing.invoice.return", { invoice: id })
      : ask(world, "billing.invoice:remove", { id, version });
  },
  /** Any record its list lets go of. */
  remove: (world, [which = 0, kind = 0]) => {
    const record = pick(
      [
        "charges.chargeback",
        "deals.deal",
        "rental.reservation",
        "vehicles.vehicle",
      ],
      kind
    );
    const { rows } = world.host.call<{ rows: Versioned[] }>(`${record}:list`, {
      limit: 100,
    });
    if (rows.length === 0) return "none";
    const { id, version } = pick(rows, which);
    const answer = ask(world, `${record}:remove`, { id, version });
    // A card without a single use is a slip: the days behind are without it, too.
    if (answer === "ok" && record === "vehicles.vehicle") world.past.clear();
    return answer;
  },
  /**
   * Every record is opened and printed, one let go of too: each answers or refuses, none faults
   * on what another step cancelled, took back or removed.
   */
  look: (world) => {
    for (const [table, key, channels, papers] of LOOKS)
      for (const { id } of all<Id>(world, `SELECT id FROM ${table}`)) {
        for (const channel of channels) ask(world, channel, { [key]: id });
        for (const output of papers)
          ask(world, "outputs.render", { output, record: id });
      }
    for (const channel of ["dashboard.today", "vehicles.docs.due"])
      ask(world, channel, undefined);
  },
  day: (world) => {
    world.clock.now += DAY_MS;
  },
};

/** What each source is owed: its debts less those taken back; no payment is among them. */
const LEFT = `SELECT source_type AS type, source_id AS source,
    SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END) AS amount
  FROM party_movement WHERE (side = 'debit') = (reversal_of IS NULL) GROUP BY 1, 2`;

/** What the reports say of a day: its rentals, its income, its sales. */
const reportsOf = (world: World, day: string): string => {
  const { host } = world;
  const period = { from: day, to: day };
  const report = (
    id: string,
    keys: readonly string[],
    filters: object = {},
    more: object = {}
  ): string[] =>
    host
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        {
          id,
          request: { filters: { period, ...filters }, limit: 500, ...more },
        }
      )
      .rows.map(({ values }) => keys.map((key) => values[key]).join(" "))
      .toSorted();
  const fleet = ["vehicles", "rentals", "rented_days", "days", "occupancy"];
  return JSON.stringify([
    report("occupancy", ["plate", ...fleet]),
    report("occupancy", fleet, { by: "class" }),
    report("rental-income", ["code", "item", "amount"]),
    report("sales", ["code", "price", "cost", "partners", "ours"]),
    report(
      "vehicle-profit",
      ["item", "income", "expense"],
      {},
      { grouping: "item" }
    ).filter((row) => !row.startsWith("Kira ")),
    report("vehicle-expenses", ["amount", "vat"]),
    // What each kind of record owes and the tills held at the day's end, merged accounts together.
    all<{ said: string }>(
      world,
      `SELECT source_type || ' ' || SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END) AS said
         FROM party_movement WHERE date <= ?1 GROUP BY source_type
          HAVING SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END) <> 0
       UNION ALL
       SELECT account_id || ' ' || SUM(amount) FROM treasury_movement WHERE date <= ?1
        GROUP BY account_id HAVING SUM(amount) <> 0 ORDER BY 1`,
      day
    ).map(({ said }) => said),
  ]);
};

/**
 * The day's rent by the vehicles' profit. A swap shares a debt among other vehicles than before:
 * each one's part is without VAT, so the sum may move by their kuruş.
 */
const rentOf = ({ host }: World, day: string): number =>
  host
    .call<{ rows: { values: { item: string; income: number } }[] }>(
      "dashboard.report.page",
      {
        id: "vehicle-profit",
        request: { filters: { period: { from: day, to: day } }, limit: 500 },
      }
    )
    .rows.filter(({ values }) => values.item === "Kira")
    .reduce((sum, { values }) => sum + values.income, 0);

const INVARIANTS: readonly Invariant<World>[] = [
  {
    name: "what is written later leaves the days behind as they were",
    check: (world) => {
      const { clock, engine, past } = world;
      const yesterday = addDays(engine.clock.today(), -1);
      if (yesterday < FIRST_DAY) return [];
      if (!past.has(yesterday))
        past.set(yesterday, {
          said: reportsOf(world, yesterday),
          rent: rentOf(world, yesterday),
        });
      // One of the days in every state, each in its turn.
      const days = [...past];
      const [day, { rent, said }] = days[
        Math.floor(clock.now / 7) % days.length
      ] as [string, Past];
      const says = reportsOf(world, day);
      const rents = rentOf(world, day);
      return [
        ...(says === said ? [] : [`${day}: ${said} -> ${says}`]),
        ...(Math.abs(rents - rent) <= 5
          ? []
          : [`${day}: the rent ${String(rent)} -> ${String(rents)}`]),
      ];
    },
  },
  {
    name: "a charge keeps the day of its debt; one without has none, or the day it was given up",
    check: (world) =>
      all<Id>(
        world,
        `SELECT h.id AS id FROM trip_chargeback h LEFT JOIN party_movement m
           ON m.source_type = 'trip.chargeback' AND m.source_id = h.id AND m.side = 'debit'
             AND m.reversal_of IS NULL AND m.reversed_by IS NULL AND m.deleted_at IS NULL
         WHERE (CASE WHEN h.uncharged_on IS NULL THEN h.charged_on END) IS NOT m.date`
      ).map(({ id }) => id),
  },
  {
    // 1: a plate is booked once at a time, and the class is never sold twice.
    name: "no vehicle is with two renters",
    check: (world) => {
      const twice = all<Id>(
        world,
        `SELECT a.id AS id FROM trip_rental_line a JOIN trip_rental_line b
           ON b.vehicle_id = a.vehicle_id AND b.id > a.id
          AND a.deleted_at IS NULL AND b.deleted_at IS NULL
          AND a.status IN ('reserved', 'out') AND b.status IN ('reserved', 'out')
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
      // Nor is one sold since: only a vehicle promised by its plate is held back from a buyer.
      const sold = all<{ count: number }>(
        world,
        "SELECT COUNT(*) AS count FROM trip_vehicle WHERE status = 'sold' AND deleted_at IS NULL AND class_id = ?",
        world.classId
      )[0] as { count: number };
      const free = classFree(whole, inService) + sold.count;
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
            .call<{
              rows: { km: number; isTrusted: boolean; isVoided: boolean }[];
            }>("vehicles.meter.history", { vehicle: id })
            .rows.find((row) => row.isTrusted && !row.isVoided);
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
    // 4: a deposit is never cut over what was held.
    name: "a deposit is cut within itself",
    check: (world) =>
      all<Id>(
        world,
        `SELECT id FROM trip_deposit WHERE captured > amount
           OR (status IN ('released', 'refunded') AND closed_at IS NULL)`
      ).map(({ id }) => id),
  },
  {
    // 5: a file's line is one charge, and a charge is of a rental its vehicle was out in.
    name: "a toll is charged once, to who had the vehicle",
    check: (world) =>
      all<Id>(
        world,
        `SELECT MIN(id) AS id FROM trip_chargeback WHERE source_hash IS NOT NULL
             AND deleted_at IS NULL
           GROUP BY source_hash HAVING COUNT(*) > 1
         UNION ALL
         SELECT c.id FROM trip_chargeback c JOIN trip_rental_line l ON l.id = c.line_id
          WHERE c.vehicle_id <> l.vehicle_id`
      ).map(({ id }) => id),
  },
  {
    // 6: what a delivered sale leaves is given out to the kuruş.
    name: "a sale is shared whole",
    check: (world) =>
      all<Id & { given: number; whole: number }>(
        world,
        `SELECT d.id AS id, d.price - CASE k.ownership WHEN 'consignment' THEN 0
              ELSE k.purchase_price + COALESCE((SELECT SUM(e.amount) FROM trip_vehicle_expense e
                WHERE e.object_id = k.object_id AND e.created_at >= k.created_at
                  AND e.created_at <= d.delivered_at), 0) END AS whole,
            COALESCE((SELECT SUM(s.amount) FROM trip_deal_distribution s WHERE s.deal_id = d.id), 0) AS given
         FROM trip_deal d JOIN trip_stock_vehicle k ON k.id = d.stock_vehicle_id
         WHERE d.stage = 'delivered'`
      )
        .filter(({ given, whole }) => given !== whole)
        .map(({ id, given, whole }) => `${id}: ${String([given, whole])}`),
  },
  {
    // 7: a vehicle is in one open sale at most.
    name: "a vehicle is in one open sale",
    check: (world) =>
      all<Id>(
        world,
        `SELECT stock_vehicle_id AS id FROM trip_deal WHERE stage <> 'cancelled'
           AND deleted_at IS NULL GROUP BY stock_vehicle_id HAVING COUNT(*) > 1`
      ).map(({ id }) => id),
  },
  {
    // 8: a rental, a charge and a sale are each owed once, and it is their amount.
    name: "a rental and a sale are owed once",
    check: (world) =>
      all<Id & { asked: number; owed: number | null }>(
        world,
        `SELECT * FROM (
           SELECT k.id AS id, CASE WHEN k.status IN ('open', 'returned', 'closed') THEN k.total ELSE 0 END AS asked,
             (SELECT amount FROM (${LEFT}) WHERE type = 'trip.rental_contract' AND source = k.id) AS owed
           FROM trip_rental_contract k
           UNION ALL
           SELECT c.id, CASE WHEN c.status IN ('charged', 'disputed') THEN c.amount + c.fee_amount ELSE 0 END,
             (SELECT amount FROM (${LEFT}) WHERE type = 'trip.chargeback' AND source = c.id)
           FROM trip_chargeback c
           UNION ALL
           SELECT d.id, CASE WHEN d.stage = 'delivered' THEN d.price ELSE 0 END,
             (SELECT amount FROM (${LEFT}) WHERE type = 'trip.deal' AND source = d.id)
           FROM trip_deal d) WHERE asked <> COALESCE(owed, 0)`
      ).map(({ id, asked, owed }) => `${id}: ${String([asked, owed])}`),
  },
  {
    // 9: the till's balance is its movements.
    name: "the till adds up",
    check: (world) =>
      all<Id & { kept: number; summed: number }>(
        world,
        `SELECT b.account_id AS id, b.balance AS kept, COALESCE((SELECT SUM(m.amount)
            FROM treasury_movement m WHERE m.account_id = b.account_id), 0) AS summed
         FROM treasury_balance b`
      )
        .filter(({ kept, summed }) => kept !== summed)
        .map(({ id, kept, summed }) => `${id}: ${String([kept, summed])}`),
  },
  {
    // 9: every card is in one count, the one after it, and in no other.
    name: "the counts have every card once",
    check: (world) => {
      const [row] = all<{ counted: number; taken: number }>(
        world,
        `SELECT COALESCE((SELECT SUM(json_extract(c.value, '$.expected'))
             FROM treasury_session s, json_each(s.comparisons) c), 0) AS counted,
           COALESCE((SELECT SUM(m.amount) FROM treasury_movement m
             JOIN treasury_account a ON a.id = m.account_id AND a.kind = 'pos'
             WHERE m.created_at <= (SELECT MAX(closed_at) FROM treasury_session)), 0) AS taken`
      ) as [{ counted: number; taken: number }];
      return row.counted === row.taken
        ? []
        : [String([row.counted, row.taken])];
    },
  },
  {
    // The vehicle a contract keeps for its search is that of its last line.
    name: "a contract names its last vehicle",
    check: (world) =>
      all<Id>(
        world,
        `SELECT t.id AS id FROM trip_rental_contract t WHERE t.deleted_at IS NULL AND t.vehicle_id IS NOT (
           SELECT l.vehicle_id FROM trip_rental_line l WHERE l.contract_id = t.id AND l.deleted_at IS NULL
           ORDER BY l.starts_at DESC, l.created_at DESC, l.id DESC LIMIT 1)`
      ).map(({ id }) => id),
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

/** The faults of so many worlds of 60 steps, the steps that lead somewhere more often than the rest. */
const worlds = (seeds: number, more: readonly string[]) =>
  checkWorlds({
    seeds: Array.from({ length: seeds }, (_, index) => index + 1),
    length: 60,
    ops: [
      "book",
      "book",
      "step",
      "step",
      "intake",
      "sell",
      "deliver",
      "spend",
      // A deposit is cut only of what a rental on its way owes: seldom met by chance.
      "collect",
      "deposit",
      "deposit",
      // A toll finds its rental only when one was out as that day began.
      "tolls",
      "invoice",
      ...more,
    ],
    run,
  });

describe("S13: random worlds keep section 3.4's promises", () => {
  it("keeps every invariant over 200 seeds", () => {
    expect(
      worlds(Number(process.env["SEEDS"] ?? 200), [
        // The records are opened in the worlds below, where it is asked often.
        ...Object.keys(STEPS).filter((name) => name !== "look"),
      ])
    ).toEqual([]);
    // A world that only refuses proves nothing: each of these was done somewhere.
    expect([...done].sort()).toEqual([
      "billing.collect",
      "billing.collect.reverse",
      "billing.deposit.capture",
      "billing.deposit.refund",
      "billing.deposit.release",
      "billing.deposit.reverse",
      "billing.deposit.take",
      "billing.invoice.cancel",
      "billing.invoice.draft",
      "billing.invoice.issue",
      "billing.invoice.return",
      "billing.invoice:remove",
      "charges.charge",
      "charges.chargeback:remove",
      "charges.import",
      "charges.waive",
      "deals.cancel",
      "deals.deal:save",
      "deals.deliver",
      "deals.deliver.reverse",
      "party.duplicates.merge",
      "rates.tariff.save",
      "rental.contract.cancel",
      "rental.contract.save",
      "rental.extend",
      "rental.handover.in",
      "rental.handover.out",
      "rental.reservation:remove",
      "rental.reservation:save",
      "rental.return.close",
      "rental.swap",
      "stock.returnToOwner",
      "stock.vehicle:remove",
      "stock.vehicle:save",
      "treasury.session.close",
      "undo",
      "upkeep.back",
      "upkeep.send",
      "vehicles.expense.reverse",
      "vehicles.expense:save",
      "vehicles.meter.confirm",
      "vehicles.meter.record",
      "vehicles.vehicle:remove",
      "vehicles.vehicle:save",
    ]);
  }, 600_000);

  it("opens and prints every record, whatever was cancelled, taken back or removed", () => {
    expect(
      worlds(Number(process.env["SEEDS"] ?? 40), [
        ...Object.keys(STEPS),
        "look",
        "extend",
        "extend",
        "invoice",
        "remove",
      ])
    ).toEqual([]);
  }, 600_000);
});
