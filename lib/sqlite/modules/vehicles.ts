import type { Row } from "@handijitcom/data";
import { newId } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import type { Kurus } from "@handijitcom/decimal";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  MeterReading,
  ObjectId,
  ReadingId,
} from "@handijitcom/domain-asset";
import { EXPIRY_KINDS } from "@handijitcom/domain-vehicle";
import type {
  DamageMarkId,
  DamageMarkInput,
  ExpiryKind,
} from "@handijitcom/domain-vehicle";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  CUSTOMER,
  EXPENSE,
  EXPENSE_KINDS,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { factsOf } from "../facts";
import { accountName, setPayable } from "../account";
import { damageMark, day, id, reason } from "../input";
import { TRIP_TABLE } from "../schema";
import { CARD_JOINS, cardSelect, plateSql, vehicleUse } from "../vehicle-card";
import {
  ONE_VEHICLE_BINDS,
  ONE_VEHICLE_MONEY,
  WITH_RENT,
} from "../vehicle-money";
import type { Named, TripWorld } from "../world";

/** A date no document ends on: an empty one never comes first. */
const NEVER = "'9999-12-31'";
const NEXT_DOCUMENT = `NULLIF(MIN(COALESCE(p.inspection_due_on, ${NEVER}),
  COALESCE(p.traffic_insurance_ends_on, ${NEVER}), COALESCE(p.casco_ends_on, ${NEVER})), ${NEVER})`;

/** What a vehicle is doing: with a renter, promised for today, or what the user said it is. */
const stateSql = (today: string): string => `CASE
  WHEN EXISTS (SELECT 1 FROM trip_rental_line l WHERE l.vehicle_id = t.id
    AND l.status = 'out' AND l.deleted_at IS NULL) THEN 'rented'
  WHEN t.status = 'available' AND EXISTS (SELECT 1 FROM trip_rental_line l
    WHERE l.vehicle_id = t.id AND l.status = 'reserved' AND l.deleted_at IS NULL
      AND l.starts_at < '${addDays(today, 1)}') THEN 'reserved'
  ELSE t.status END`;

/** The fleet's own vehicles (`t`): one that is only for sale is the stock's. */
const IN_FLEET = `(t.class_id IS NOT NULL OR NOT EXISTS (
  SELECT 1 FROM trip_stock_vehicle k WHERE k.object_id = t.object_id AND k.deleted_at IS NULL))`;

/** What is still here: of the stock, what was neither sold nor given back to its owner. */
const NOT_GONE = `(t.class_id IS NOT NULL OR NOT EXISTS (
  SELECT 1 FROM trip_stock_vehicle k WHERE k.object_id = t.object_id AND k.deleted_at IS NULL
    AND k.status IN ('sold', 'returned_to_owner')))`;

/** Every vehicle an expense may be of: the fleet's and those in stock, by their plates. */
const everyVehicle = (
  { cards, data }: TripWorld,
  { list }: RecordService
): Named => ({
  list,
  get: (vehicle) =>
    (data.db
      .prepare(
        `SELECT t.id AS id, t.version AS version, ${plateSql("o.code")} AS plate
         FROM trip_vehicle t JOIN asset_object o ON o.id = t.object_id
         WHERE t.id = ? AND t.deleted_at IS NULL`
      )
      .get(vehicle) as RecordServiceRow | undefined) ?? null,
  find: (_field, plate) => {
    const found = cards.byPlate(plate);
    return found === null ? [] : [found.vehicleId];
  },
});

const vehicleRecord = (world: TripWorld): RecordService => {
  const { cards, clock, data, program, setting } = world;
  const state = (): string => stateSql(clock.today());
  const isDue = (): string =>
    `COALESCE(${NEXT_DOCUMENT} <= '${addDays(clock.today(), setting("vehicles.docWarnDays"))}', 0)`;
  // Who has it now and until when, read beside the page's own rows.
  const renter = data.db.prepare(
    `SELECT c.name AS renter_name, k.ends_at AS back_at FROM trip_rental_line l
       JOIN trip_rental_contract k ON k.id = l.contract_id
       JOIN party_account a ON a.id = k.account_id
       JOIN party_contact c ON c.id = a.contact_id
     WHERE l.vehicle_id = ? AND l.status = 'out' AND l.deleted_at IS NULL LIMIT 1`
  );
  const record = tableView(data, {
    table: TRIP_TABLE.vehicle,
    joins: CARD_JOINS,
    where: IN_FLEET,
    select: () => `${cardSelect("t")}, t.object_id AS object_id,
      t.class_id AS vehicle_class,
      (SELECT g.name FROM trip_vehicle_class g WHERE g.id = t.class_id) AS vehicle_class_name,
      t.ownership AS ownership, t.status AS status,
      NULLIF(t.hgs_tag_no, '') AS hgs_tag_no, ${state()} AS state,
      NULLIF(t.status_note, '') AS status_note, t.status_until AS status_until,
      ${NEXT_DOCUMENT} AS next_document_on, ${isDue()} AS is_document_due`,
    booleans: ["is_foreign_plate", "is_document_due"],
    read: ({ id: vehicle, state: now, status_until: until }) =>
      now === "rented"
        ? (renter.get(vehicle) as Row)
        : { renter_name: null, back_at: until ?? null },
    search: "t.search",
    name: "o.code_key",
    sorts: {
      title: "p.search",
      state: "state",
      next_document_on: `COALESCE(${NEXT_DOCUMENT}, ${NEVER})`,
    },
    filters: {
      state: (value) => ({
        sql: `(${state()}) IN (${(value as string[]).map(() => "?").join(",")})`,
        params: value as string[],
      }),
      "vehicle-class": "t.class_id",
      "document-due": (value) => ({
        sql: `${isDue()} = ${value === true ? 1 : 0}`,
        params: [],
      }),
    },
  });
  return {
    list: record.list,
    get: record.get,
    // A file names its vehicles by their plates, however they are written.
    find: (field, value) => {
      if (field !== "plate") return undefined;
      const found = cards.byPlate(value);
      return found === null || record.get(found.vehicleId) === null
        ? []
        : [found.vehicleId];
    },
    save: ({ id: vehicleId, version, values }, previous) => {
      const value = (field: string): unknown =>
        (Object.hasOwn(values, field) ? values[field] : previous?.[field]) ??
        null;
      if (program.isModuleOn("rates") && value("vehicle_class") === null)
        throw tripError("INVALID", "Araç sınıfını seçin.", "vehicle_class");
      const status = value("status");
      return cards.save(
        value,
        vehicleId === null
          ? null
          : { ...cards.keysOf(vehicleId), version: version as number },
        {
          class_id: value("vehicle_class"),
          // Asked no more: what an earlier version wrote stays.
          ownership: value("ownership") ?? "owned",
          status,
          hgs_tag_no: value("hgs_tag_no") ?? "",
          // Why it was away is over once the state is another.
          ...(status === previous?.["status"]
            ? {}
            : { status_note: "", status_until: null }),
        }
      ).vehicleId;
    },
    remove: ({ id: vehicleId }) => {
      const keys = cards.keysOf(vehicleId);
      const use = vehicleUse(data, keys);
      if (use !== null)
        throw tripError(
          "CONFLICT",
          `${use} olan araç silinmez; durumunu Hizmet dışı yapın.`
        );
      cards.remove(keys);
    },
  };
};

const EXPENSE_LABEL = `CASE t.kind ${EXPENSE_KINDS.map(
  ({ value, label }) => `WHEN '${value}' THEN '${label}'`
).join(" ")} END`;

/** The vehicles' expenses: a ledger, each row taken back by a row of its own. */
const expenseRecord = (world: TripWorld): RecordService => {
  const { cards, clock, data, services } = world;
  const store = createStore(factsOf(world), TRIP_TABLE.vehicle_expense);
  const record = tableView(data, {
    table: TRIP_TABLE.vehicle_expense,
    joins: `${CARD_JOINS}
      JOIN trip_vehicle v ON v.object_id = t.object_id AND v.deleted_at IS NULL`,
    // What was taken back and the row that did it are the history's and the reports', not the list's.
    where: `t.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM trip_vehicle_expense r
      WHERE r.reverses_id = t.id AND r.deleted_at IS NULL)`,
    select: `v.id AS vehicle, t.kind AS expense_kind, t.spent_on AS spent_on,
      t.amount AS amount, NULLIF(t.vat_amount, 0) AS vat_amount,
      t.supplier_account_id AS supplier, ${accountName("t.supplier_account_id")} AS supplier_name,
      (SELECT m.method FROM treasury_movement m WHERE m.id = t.treasury_movement_id) AS paid_from,
      t.km AS km, NULLIF(t.note, '') AS note,
      t.amount + t.vat_amount AS total, 0 AS is_reversed,
      ${EXPENSE_LABEL} || ' · ' || ${plateSql("o.code")} AS title`,
    booleans: ["is_reversed"],
    search: "v.search",
    name: "t.spent_on",
    sorts: { total: "t.amount + t.vat_amount" },
    filters: {
      kind: "t.kind",
      vehicle: "v.id",
      period: (value) => {
        const { from, to } = value as { from?: string; to?: string };
        return {
          sql: "t.spent_on >= ? AND t.spent_on <= ?",
          params: [from ?? "", to ?? "9999-12-31"],
        };
      },
    },
  });
  const final = (): never => {
    throw tripError(
      "WRONG_STATUS",
      "Masraf değişmez; yanlışsa geri alıp yenisini yazın."
    );
  };
  return {
    list: record.list,
    get: record.get,
    asks: true,
    save: ({ values, accept = [] }, previous) => {
      if (previous !== null) return final();
      const vehicle = values["vehicle"] as string;
      const { objectId } = cards.keysOf(vehicle);
      const amount = values["amount"] as number;
      const vat = (values["vat_amount"] ?? 0) as number;
      const expenseId = newId();
      const { plate } = cards.profile(objectId);
      const paidFrom = (values["paid_from"] ?? null) as
        "cash" | "wire_transfer" | null;
      const supplier = (values["supplier"] ?? null) as string | null;
      const payment =
        paidFrom === null
          ? null
          : services.treasury.recordMovement({
              kind: "expense",
              accountId: services.treasury.accountFor({ method: paidFrom }).id,
              amount: (amount + vat) as Kurus,
              // The till's money goes out today, whenever the expense was made.
              date: clock.today(),
              method: paidFrom,
              ...(supplier === null
                ? {}
                : {
                    partyName: world.record(CUSTOMER.id).get(supplier)?.[
                      "name"
                    ] as string,
                  }),
              documentRef: plate,
              description: `Araç masrafı ${plate}`,
              sourceType: TRIP_RECORD_TYPES.vehicleExpense,
              sourceId: expenseId,
              accept,
            });
      store.insert({
        id: expenseId,
        object_id: objectId,
        kind: values["expense_kind"],
        spent_on: values["spent_on"],
        amount,
        vat_amount: vat,
        supplier_account_id: supplier,
        km: values["km"] ?? null,
        note: values["note"] ?? "",
        treasury_movement_id: payment?.id ?? null,
      });
      setPayable(services.party, {
        sourceType: TRIP_RECORD_TYPES.vehicleExpense,
        sourceId: expenseId,
        accountId: payment === null ? supplier : null,
        amount: amount + vat,
        date: values["spent_on"] as string,
        reference: `Araç masrafı ${plate}`,
      });
      return expenseId;
    },
    remove: final,
    // An import's undo takes the row back on its own day: it never was.
    undoInsert: ({ id: expenseId }) => {
      reverseExpense(world, expenseId, true);
    },
  };
};

/**
 * Takes an expense back: a row of its whole amount below zero, and the supplier's credit, both
 * today. The days before keep it; the two rows of one day fall together.
 */
const reverseExpense = (
  world: Pick<TripWorld, "clock" | "data" | "services">,
  expenseId: string,
  isUndo = false
): void => {
  const { clock, services } = world;
  const { plans } = services.assets;
  const store = createStore(factsOf(world), TRIP_TABLE.vehicle_expense);
  const row = store.require(expenseId);
  if (
    row["reverses_id"] !== null ||
    store.list({ where: "reverses_id = ?", params: [expenseId] }).length > 0
  )
    throw tripError("WRONG_STATUS", "Bu masraf zaten geri alınmış.");
  const spentOn = row["spent_on"] as string;
  const today = clock.today();
  const goesOn = isUndo || today < spentOn ? spentOn : today;
  store.insert({
    object_id: row["object_id"],
    kind: row["kind"],
    spent_on: goesOn,
    amount: -(row["amount"] as number),
    vat_amount: -(row["vat_amount"] as number),
    supplier_account_id: row["supplier_account_id"],
    note: row["note"],
    reverses_id: expenseId,
  });
  if (row["treasury_movement_id"] !== null)
    services.treasury.takeBack(row["treasury_movement_id"] as never, {
      reason: "Araç masrafı geri alındı",
    });
  // A maintenance taken back was not done: its plan counts from the one before.
  for (const { id: ruleId } of plans.list(row["object_id"] as ObjectId))
    for (const done of plans.completions(ruleId))
      if (!done.voided && done.source?.id === expenseId)
        plans.voidCompletion(done.id, "Bakımın masrafı geri alındı");
  setPayable(services.party, {
    sourceType: TRIP_RECORD_TYPES.vehicleExpense,
    sourceId: expenseId,
    accountId: null,
    amount: 0,
    date: spentOn,
    reversedOn: goesOn,
    reference: "",
  });
};

/** `vehicles`: the vehicles, their km, their damage, their expenses and their papers' end days. */
const vehiclesModule = (world: TripWorld): OperationTable => {
  const { bridge, cards, clock, data, hooks, operations, services, setting } =
    world;
  const { assets, cars } = services;
  const objectOf = (vehicle: string): ObjectId => {
    if (world.record(VEHICLE.id).get(vehicle) === null && !isStocked(vehicle))
      throw tripError("NOT_FOUND", "Araç bulunamadı; silinmiş olabilir.");
    return cards.keysOf(vehicle).objectId as ObjectId;
  };
  const isStocked = (vehicle: string): boolean =>
    data.db
      .prepare("SELECT 1 FROM trip_vehicle WHERE id = ? AND deleted_at IS NULL")
      .get(vehicle) !== undefined;
  const reading = z.object({ reading: id });

  /** The papers whose end day is near or past, the soonest first; what is sold is left out. */
  const documentsDue = (withinDays: number, where = NOT_GONE) => {
    const states = new Map(
      (
        data.db
          .prepare(
            `SELECT t.object_id AS objectId, t.id AS vehicleId FROM trip_vehicle t
             WHERE t.deleted_at IS NULL AND t.status <> 'sold' AND ${where}`
          )
          .all() as { objectId: string; vehicleId: string }[]
      ).map((row) => [row.objectId, row.vehicleId])
    );
    return cars.vehicles
      .expiring({
        on: clock.today(),
        withinDays,
        kinds: [...EXPIRY_KINDS] as ExpiryKind[],
      })
      .flatMap(({ objectId, plate, make, model, kind, endsOn, daysLeft }) => {
        const vehicle = states.get(objectId);
        return vehicle === undefined
          ? []
          : [
              {
                vehicle,
                plate,
                title: `${make} ${model}`.trim(),
                kind,
                endsOn,
                daysLeft,
              },
            ];
      });
  };

  hooks.today.push((today) => {
    const states = data.db
      .prepare(
        `SELECT ${stateSql(today)} AS state, COUNT(*) AS vehicles FROM trip_vehicle t
         WHERE t.deleted_at IS NULL AND ${IN_FLEET} GROUP BY 1`
      )
      .all() as { state: string; vehicles: number }[];
    const count = (...asked: string[]): number =>
      states
        .filter(({ state }) => asked.includes(state))
        .reduce((sum, { vehicles }) => sum + vehicles, 0);
    return {
      figures: {
        available: count("available"),
        rented: count("rented"),
        off: count("maintenance", "damaged", "out_of_service"),
      },
    };
  });
  // The papers of the company's own fleet; a gallery's vehicle has its stock file.
  const hasFleet = world.program.isModuleOn("rates");
  hooks.today.push(() => ({
    items: (hasFleet
      ? documentsDue(setting("vehicles.docWarnDays"), IN_FLEET)
      : []
    ).map((due) => ({
      group: "documents",
      id: `${due.vehicle}:${due.kind}`,
      record: due.vehicle,
      title: `${due.plate} · ${DOCUMENT_NAMES[due.kind]}`,
      text:
        due.daysLeft < 0
          ? `${-due.daysLeft} gün geçti`
          : due.daysLeft === 0
            ? "Bugün bitiyor"
            : `${due.daysLeft} gün kaldı`,
      due: due.endsOn,
    })),
  }));

  // Every reading, a page at a time: the package's own history ends at a thousand.
  const meterRows = data.db.prepare(
    `SELECT id FROM asset_meter_reading WHERE object_id = ? AND kind = 'reading'
     ORDER BY read_at DESC, id DESC LIMIT ? OFFSET ?`
  );
  const meterCount = data.db.prepare(
    "SELECT COUNT(*) AS total FROM asset_meter_reading WHERE object_id = ? AND kind = 'reading'"
  );
  const fleet = vehicleRecord(world);
  return {
    ...bridge(VEHICLE, fleet),
    ...bridge(EXPENSE, expenseRecord(world), {
      [VEHICLE.id]: everyVehicle(world, fleet),
    }),
    ...operationTable(operations, "vehicles", {
      "vehicles.expense.reverse": operation({
        input: z.object({ expense: id }),
        undo: "Masraf geri alındı",
        run: ({ expense }) => {
          reverseExpense(world, expense);
        },
      }),
      /** What a vehicle brought, cost and left in some days, or in all of them. */
      "vehicles.profit": operation({
        input: z.object({
          vehicle: id,
          from: day.nullable().default(null),
          to: day.nullable().default(null),
        }),
        run: ({ vehicle, from, to }) => {
          const rows = data.db
            .prepare(
              `SELECT item, SUM(income) AS income, SUM(expense) AS expense FROM (${ONE_VEHICLE_MONEY})
               WHERE object_id = ? AND day >= ? AND day <= ? GROUP BY item ${WITH_RENT} ORDER BY MIN(day), item`
            )
            .all(
              ...Array.from({ length: ONE_VEHICLE_BINDS }, () => vehicle),
              objectOf(vehicle),
              from ?? "",
              to ?? "9"
            ) as {
            item: string;
            income: number;
            expense: number;
          }[];
          const sum = (key: "expense" | "income"): number =>
            rows.reduce((total, row) => total + row[key], 0);
          const income = sum("income");
          const expense = sum("expense");
          return { items: rows, income, expense, net: income - expense };
        },
      }),
      "vehicles.meter.record": operation({
        input: z.object({
          vehicle: id,
          km: z.number().int().min(0).max(5_000_000),
          note: z.string().max(200).default(""),
        }),
        undo: "Km yazıldı",
        run: ({ vehicle, km, note }) => {
          const { id: readingId, flag } = assets.meters.post({
            objectId: objectOf(vehicle),
            value: km,
            note,
          });
          return { reading: readingId, suspicious: flag !== null };
        },
      }),
      "vehicles.meter.confirm": operation({
        input: reading,
        undo: "Km onaylandı",
        run: (input) => {
          assets.meters.confirm(input.reading as ReadingId);
        },
      }),
      "vehicles.meter.void": operation({
        input: reading.extend({ reason }),
        undo: "Km kaydı iptal edildi",
        run: (input) => {
          assets.meters.void(input.reading as ReadingId, input.reason);
        },
      }),
      "vehicles.meter.history": operation({
        input: z.object({
          vehicle: id,
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(100),
        }),
        run: ({ vehicle, offset, limit }) => ({
          rows: (
            meterRows.all(objectOf(vehicle), limit, offset) as { id: string }[]
          )
            .map(
              ({ id: reading }) =>
                assets.meters.get(reading as ReadingId) as MeterReading
            )
            .map(
              ({ id: readingId, at, value, note, flag, trusted, voided }) => ({
                id: readingId,
                at,
                km: value,
                note,
                flag,
                isTrusted: trusted,
                isVoided: voided,
              })
            ),
          total: (meterCount.get(objectOf(vehicle)) as { total: number }).total,
        }),
      }),
      "vehicles.damage.read": operation({
        input: z.object({
          vehicle: id,
          withClosed: z.boolean().default(false),
        }),
        run: ({ vehicle, withClosed }) => {
          const objectId = objectOf(vehicle);
          return {
            body: cards.profile(objectId).bodyType,
            marks: cars.damage.list({ objectId, withClosed }),
          };
        },
      }),
      "vehicles.damage.mark": operation({
        input: z.object({
          vehicle: id,
          marks: z.array(damageMark).max(100),
          removed: z
            .array(z.object({ id, version: z.number().int() }))
            .default([]),
        }),
        undo: "Hasar krokisi değişti",
        run: ({ vehicle, marks, removed }) => ({
          ids: cars.damage.record({
            objectId: objectOf(vehicle),
            source: { type: TRIP_RECORD_TYPES.vehicle, id: vehicle },
            marks: marks as unknown as DamageMarkInput[],
            removed: removed as { id: DamageMarkId; version: number }[],
          }),
        }),
      }),
      "vehicles.damage.repair": operation({
        input: z.object({
          mark: id,
          version: z.number().int(),
          note: z.string().max(500).default(""),
        }),
        undo: "Hasar onarıldı",
        run: (input) => {
          cars.damage.repair(
            input.mark as DamageMarkId,
            input.version,
            input.note
          );
        },
      }),
      "vehicles.damage.reopen": operation({
        input: z.object({ mark: id, version: z.number().int() }),
        undo: "Hasar yeniden açıldı",
        run: (input) => {
          cars.damage.reopen(input.mark as DamageMarkId, input.version);
        },
      }),
      "vehicles.docs.due": operation({
        input: z.object({ days: z.number().int().min(0).max(365) }).optional(),
        run: (input) =>
          documentsDue(input?.days ?? setting("vehicles.docWarnDays")),
      }),
    }),
  };
};

const DOCUMENT_NAMES: Readonly<Record<ExpiryKind, string>> = {
  inspection: "Muayene",
  traffic_insurance: "Trafik sigortası",
  casco: "Kasko",
};

export { DOCUMENT_NAMES, reverseExpense, vehiclesModule };
