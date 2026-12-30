import { searchText } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { TaskId } from "@handijitcom/domain-reminder";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  BODIES,
  FUELS,
  GEARS,
  tripError,
  TRIP_RECORD_TYPES,
  WANTED,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { accountName, accountPhone } from "../account";
import { id, reason } from "../input";
import { money } from "../money";
import { TRIP_TABLE } from "../schema";
import { WANTED_TASK } from "../services";
import { kmSqlOf, plateSql } from "../vehicle-card";
import type { TodayItem } from "../hooks";
import type { TripWorld } from "../world";
import { EVERY_ROW } from "../search";
import { labelOf } from "./stock";

/**
 * What a vehicle of the stock `s`, its card `p`, has to be for a wanted row `t`, whatever it costs.
 * What tells most at the least cost is asked first, and the fleet's row is looked up only for the
 * fuel or the gear.
 */
const FITS = `(t.year_min IS NULL OR p.model_year >= t.year_min)
    AND (t.year_max IS NULL OR p.model_year <= t.year_max)
    AND (t.body = '' OR p.body_type = t.body)
    AND (t.model_key = '' OR instr(p.search, t.model_key) > 0)
    AND (t.make_key = '' OR instr(p.search, t.make_key) > 0)
    AND (t.km_max IS NULL OR ${kmSqlOf("s.object_id")} <= t.km_max)
    AND ((t.fuel = '' AND t.transmission = '') OR EXISTS (SELECT 1 FROM trip_vehicle v
      WHERE v.object_id = s.object_id AND v.deleted_at IS NULL
        AND (t.fuel = '' OR v.fuel = t.fuel)
        AND (t.transmission = '' OR v.transmission = t.transmission)))`;
/** Whether the customer of a wanted row `t` bought what they looked for, once they asked for it. */
const WANTED_SOLD = `EXISTS (SELECT 1 FROM trip_deal d
  JOIN trip_stock_vehicle s ON s.id = d.stock_vehicle_id
  JOIN vehicle_profile p ON p.object_id = s.object_id AND p.deleted_at IS NULL
  WHERE d.buyer_account_id = t.account_id AND d.stage <> 'cancelled' AND d.deleted_at IS NULL
    AND d.opened_on >= t.asked_on AND ${FITS})`;
/** The stock's vehicles for sale beside a wanted row `t`, those that are what it looks for. */
const MATCH = `trip_stock_vehicle s
  JOIN vehicle_profile p ON p.object_id = s.object_id AND p.deleted_at IS NULL
  WHERE s.status = 'in_stock' AND s.deleted_at IS NULL
    AND (t.budget_max IS NULL OR s.list_price <= t.budget_max) AND ${FITS}`;
const TASK = `EXISTS (SELECT 1 FROM reminder_task k WHERE k.target_type = '${TRIP_RECORD_TYPES.wanted}'
  AND k.target_id = t.id AND k.status = 'open' AND k.deleted_at IS NULL)`;

/** Whether a wanted row still waits: neither closed nor past its last day. */
const isOpenSql = (today: string): string =>
  `(t.status = 'open' AND COALESCE(t.expires_on, '9') >= '${today}')`;
/** How many of the stock's vehicles are what it looks for. */
const MATCH_COUNT = `(SELECT COUNT(*) FROM ${MATCH})`;
/** Whether any is: the first one found answers it. */
const HAS_MATCH = `EXISTS (SELECT 1 FROM ${MATCH})`;
/** What makes each state, so that the stock is looked through only for a row that still waits. */
const stateClauses = (today: string): Readonly<Record<string, string>> => ({
  closed: `NOT ${isOpenSql(today)}`,
  matched: `(${isOpenSql(today)} AND ${HAS_MATCH})`,
  open: `(${isOpenSql(today)} AND NOT ${HAS_MATCH})`,
});
const wantedStateSql = (today: string): string =>
  `CASE WHEN NOT ${isOpenSql(today)} THEN 'closed' WHEN ${HAS_MATCH} THEN 'matched' ELSE 'open' END`;

type MatchRow = {
  readonly id: string;
  readonly plate: string;
  readonly title: string;
  readonly model_year: number | null;
  readonly km: number | null;
  readonly price: number | null;
};

/** What is looked for in one line: `Fiat Egea · 2018 ve yenisi · en çok 100.000 km`. */
const soughtText = (row: RecordServiceRow): string => {
  const [from, to] = [row["year_min"], row["year_max"]] as (number | null)[];
  const years =
    from !== null && to !== null
      ? from === to
        ? String(from)
        : `${String(from)}–${String(to)}`
      : from !== null
        ? `${String(from)} ve yenisi`
        : to !== null
          ? `${String(to)} ve eskisi`
          : "";
  return (
    [
      [row["make"], row["model"]].filter(Boolean).join(" "),
      years,
      row["km_max"] === null
        ? ""
        : `en çok ${(row["km_max"] as number).toLocaleString("tr")} km`,
      labelOf(FUELS, row["fuel"]),
      labelOf(GEARS, row["transmission"]),
      labelOf(BODIES, row["body"]),
    ]
      .filter(Boolean)
      .join(" · ") || `En çok ${money(row["budget_max"] as number)}`
  );
};

/** `wanted`: the vehicles customers wait for, and those of the stock that are it. */
const wantedModule = (world: TripWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, program, services } = world;
  if (!program.isModuleOn("wanted")) return {};
  const store = createStore(data, TRIP_TABLE.wanted);
  const isOpen = (): string => isOpenSql(clock.today());
  const toTell = (): string => `(${isOpen()} AND ${TASK} AND ${HAS_MATCH})`;

  const record: RecordService = tableRecord(data, {
    table: TRIP_TABLE.wanted,
    select:
      () => `t.account_id AS customer, ${accountName("t.account_id")} AS customer_name,
      ${accountPhone("t.account_id")} AS phone,
      NULLIF(t.make, '') AS make, NULLIF(t.model, '') AS model, t.year_min AS year_min,
      t.year_max AS year_max, t.km_max AS km_max, t.budget_max AS budget_max,
      NULLIF(t.fuel, '') AS fuel, NULLIF(t.transmission, '') AS transmission,
      NULLIF(t.body, '') AS body, t.expires_on AS expires_on, NULLIF(t.note, '') AS note,
      t.status AS status, ${isOpen()} AS is_waiting, ${TASK} AS has_task,
      CASE WHEN ${isOpen()} THEN ${MATCH_COUNT} ELSE 0 END AS matches,
      CASE WHEN t.status = 'open' AND NOT ${isOpen()} THEN 'Süresi doldu'
        ELSE NULLIF(t.close_reason, '') END AS close_reason`,
    // The stock is looked through once for a row: its count says the rest.
    read: (row) => {
      const isWaiting = row["is_waiting"] === 1;
      const isMatched = (row["matches"] as number) > 0;
      return {
        sought: soughtText(row),
        state: isWaiting ? (isMatched ? "matched" : "open") : "closed",
        is_to_tell: isWaiting && row["has_task"] === 1 && isMatched,
      };
    },
    search: `(t.search || ' ' || (SELECT c.search FROM party_contact c
      JOIN party_account a ON a.contact_id = c.id WHERE a.id = t.account_id))`,
    name: "t.created_at",
    sorts: {
      budget_max: "COALESCE(t.budget_max, 0)",
      expires_on: "COALESCE(t.expires_on, '9')",
    },
    filters: {
      state: (value) => {
        const states = stateClauses(clock.today());
        return {
          sql: `(${(value as string[]).map((state) => states[state]).join(" OR ")})`,
          params: [],
        };
      },
      "to-tell": (value) => ({
        sql: `${toTell()} = ${value === true ? "1" : "0"}`,
        params: [],
      }),
      customer: "t.account_id",
    },
    write: ({ value, previous }) => {
      if (previous !== null && previous["status"] === "closed")
        throw tripError(
          "WRONG_STATUS",
          "Kapatılan arayış değişmez; yenisini açın."
        );
      const text = (field: string): string => (value(field) ?? "") as string;
      return {
        account_id: value("customer"),
        make: text("make"),
        model: text("model"),
        make_key: searchText(text("make")),
        model_key: searchText(text("model")),
        ...Object.fromEntries(
          ["year_min", "year_max", "km_max", "budget_max", "expires_on"].map(
            (field) => [field, value(field)]
          )
        ),
        ...Object.fromEntries(
          ["fuel", "transmission", "body", "note"].map((field) => [
            field,
            text(field),
          ])
        ),
        status: "open",
        ...(previous === null ? { asked_on: clock.today() } : {}),
      };
    },
    canRemove: (row) => {
      endTask(row.id);
    },
  });

  const targetOf = (wanted: string) => ({
    type: TRIP_RECORD_TYPES.wanted,
    id: wanted,
  });
  /** The open task to tell a customer, done or no more needed. */
  const endTask = (wanted: string, isTold = false): boolean => {
    const [task] = services.tasks.listTasks({
      target: targetOf(wanted),
      kind: WANTED_TASK,
    }).items;
    if (task === undefined) return false;
    services.tasks[isTold ? "completeTask" : "cancelTask"](
      task.id as TaskId,
      task.version
    );
    return true;
  };
  const need = (wanted: string): RecordServiceRow => {
    const row = record.get(wanted);
    if (row === null) throw tripError("NOT_FOUND", "Arayış bulunamadı.");
    return row;
  };
  const vehiclesFor = (wanted: string): MatchRow[] =>
    data.db
      .prepare(
        `SELECT s.id AS id, ${plateSql("(SELECT o.code FROM asset_object o WHERE o.id = s.object_id)")} AS plate, TRIM(p.make || ' ' || p.model) AS title,
           p.model_year AS model_year, ${kmSqlOf("s.object_id")} AS km, s.list_price AS price
         FROM trip_wanted t, ${MATCH} AND t.id = ? AND ${isOpen()} ORDER BY s.list_price, s.id`
      )
      .all(wanted) as MatchRow[];
  const wantedFor = (vehicle: string) =>
    (
      data.db
        .prepare(
          `SELECT t.id AS id FROM trip_wanted t, ${MATCH} AND s.id = ? AND ${isOpen()}
             AND t.deleted_at IS NULL ORDER BY t.created_at, t.id`
        )
        .all(vehicle) as { id: string }[]
    ).map((row) => need(row.id));

  hooks.events.on("trip.stock.changed", ({ stockVehicleId }) => {
    for (const row of wantedFor(stockVehicleId)) {
      const isWaiting =
        services.tasks.listTasks({
          target: targetOf(row.id),
          kind: WANTED_TASK,
        }).total > 0;
      if (!isWaiting)
        services.tasks.addTask({
          title: `${row["customer_name"] as string}: aradığı araç geldi`,
          kind: WANTED_TASK,
          target: targetOf(row.id),
          dueDate: clock.today(),
        });
    }
  });
  const waiting = () =>
    record.list({
      search: "",
      filters: { "to-tell": true },
      sort: { field: "created_at", direction: "asc" },
      offset: 0,
      limit: EVERY_ROW,
    });
  hooks.today.push(() => {
    const { rows, total } = waiting();
    const items = rows.map((row): TodayItem => ({
      group: "wanted",
      id: row.id,
      record: row.id,
      title: `${row["customer_name"] as string} · ${row["sought"] as string}`,
      text: `Stokta eşleşen ${String(row["matches"])} araç var; haber verin`,
      due: null,
    }));
    return { figures: { wantedToTell: total }, items };
  });

  return {
    ...bridge(WANTED, record),
    ...operationTable(operations, "wanted", {
      // A wanted vehicle's stock, or the customers one stock vehicle is what they look for.
      "wanted.matches": operation({
        input: z.union([z.object({ wanted: id }), z.object({ vehicle: id })]),
        run: (asked) =>
          "wanted" in asked
            ? { vehicles: vehiclesFor(need(asked.wanted).id), wanted: [] }
            : {
                vehicles: [],
                wanted: wantedFor(asked.vehicle).map((row) => ({
                  id: row.id,
                  customer: row["customer"],
                  name: row["customer_name"],
                  sought: row["sought"],
                  budget: row["budget_max"],
                  isToTell: row["is_to_tell"],
                })),
              },
      }),
      "wanted.told": operation({
        input: z.object({ wanted: id }),
        undo: "Haber verildi",
        run: ({ wanted }) => {
          if (!endTask(need(wanted).id, true))
            throw tripError(
              "WRONG_STATUS",
              "Bu arayış için verilecek haber yok."
            );
        },
      }),
      "wanted.close": operation({
        input: z.object({ wanted: id, reason }),
        undo: "Arayış kapatıldı",
        run: ({ wanted, reason: why }) => {
          const row = need(wanted);
          if (row["status"] !== "open")
            throw tripError("WRONG_STATUS", "Bu arayış zaten kapalı.");
          endTask(wanted);
          store.update(wanted, row.version, {
            status: "closed",
            close_reason: why,
          });
        },
      }),
    }),
  };
};

export { MATCH_COUNT, WANTED_SOLD, wantedModule, wantedStateSql };
