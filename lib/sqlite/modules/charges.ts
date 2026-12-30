import type { RecordService } from "@handijitcom/engine-kit";
import {
  flagClause,
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { addDays } from "@handijitcom/date";
import type { ColumnMapping } from "@handijitcom/data";
import {
  CHARGE_KINDS,
  CHARGEBACK,
  CUSTOMER,
  omit,
  ROAD_KINDS,
  stayAt,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { z } from "zod";

import type { Charges } from "../charges";
import { createRoadImport, ROAD_FIELDS } from "../charges-import";
import type { RoadRequest, RoadState } from "../charges-import";
import { id, reason } from "../input";
import { draftInvoice } from "../invoicing";
import { chargeSearch } from "../search";
import { plateSql } from "../vehicle-card";
import type { TodayItem } from "../hooks";
import type { TripWorld } from "../world";
import { TRIP_TABLE } from "../schema";

const ROAD = ROAD_KINDS.map(({ value }) => `'${value}'`).join(", ");
/** The charges whose debt is not paid yet, read from the open items: few of the many there are. */
const OWED_IDS = `SELECT json_group_array(pm.source_id) AS ids FROM party_open_item oi
  CROSS JOIN party_movement pm ON pm.id = oi.movement_id
  WHERE pm.source_type = '${TRIP_RECORD_TYPES.chargeback}' AND oi.open_amount > 0`;
/** Whether a row is one of them. Binds their ids, read once for a list's page and its count. */
const OWED = "t.id IN (SELECT value FROM json_each(?))";
/** The same of one row, for the few a page shows: the set above would be read for them whole. */
const ROW_OWED = `EXISTS (SELECT 1 FROM party_movement pm
  CROSS JOIN party_open_item oi ON oi.movement_id = pm.id
  WHERE pm.source_type = '${TRIP_RECORD_TYPES.chargeback}' AND pm.source_id = t.id AND oi.open_amount > 0)`;
/** What is still owed of a row that was put on the renter's account. */
const ROW_OPEN = `COALESCE((SELECT SUM(oi.open_amount) FROM party_movement pm
  CROSS JOIN party_open_item oi ON oi.movement_id = pm.id
  WHERE pm.source_type = '${TRIP_RECORD_TYPES.chargeback}' AND pm.source_id = t.id AND oi.open_amount > 0), 0)`;
const WAITING = "('unmatched', 'matched')";
/**
 * What makes each state, so that a list of one reads only its rows. `+`: those still owed are read
 * from the open debts, few beside the charges ever collected.
 */
const stateClauses = (
  today: string,
  owed = OWED
): Readonly<Record<string, string>> => {
  const inTime = `(t.due_on IS NULL OR t.due_on >= '${today}')`;
  return {
    unmatched: `(t.status = 'unmatched' AND ${inTime})`,
    matched: `(t.status = 'matched' AND ${inTime})`,
    late: `(t.status IN ${WAITING} AND t.due_on < '${today}')`,
    charged: `(+t.status = 'charged' AND ${owed})`,
    collected: `(t.status = 'charged' AND NOT ${owed})`,
    disputed: "t.status = 'disputed'",
    waived: "t.status = 'waived'",
  };
};
const KIND_LABEL = `CASE t.kind ${CHARGE_KINDS.map(
  ({ value, label }) => `WHEN '${value}' THEN '${label}'`
).join(" ")} END`;
/** The most rows the preview of a file shows; what is wrong comes first. */
const SHOWN_ROWS = 300;
const STATE_ORDER: Readonly<Record<RoadState, number>> = {
  failed: 0,
  office: 1,
  matched: 2,
  duplicate: 3,
};

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const request = z.object({
  file: z.enum(["toll", "fine"]),
  headers: z.array(z.string()).max(200),
  rows: z.array(z.array(cell)).max(50_000),
  firstRow: z.number().int().min(1).default(2),
  mapping: z.record(z.string(), z.number().int().min(0).nullable()).optional(),
});

/** `charges`: the road's tolls and fines, whose each is, and the renter's account. */
const chargesModule = (world: TripWorld, charges: Charges): OperationTable => {
  const { bridge, clock, data, hooks, operations } = world;
  const road = createRoadImport(world);
  const { store } = charges;

  /** Whose a vehicle was at a moment, as the row keeps it. */
  const matchOf = (vehicle: string, at: string) => {
    const line = stayAt(road.staysOf(vehicle), at);
    return { line_id: line, status: line === null ? "unmatched" : "matched" };
  };

  const chargeRecord = (): RecordService => {
    const text = chargeSearch(data.db);
    const record = tableRecord(data, {
      table: TRIP_TABLE.chargeback,
      // What only the shown rows need is joined so that the count does not read it.
      joins: `LEFT JOIN trip_vehicle v ON v.id = t.vehicle_id
        LEFT JOIN asset_object o ON o.id = v.object_id
        LEFT JOIN vehicle_profile p ON p.object_id = v.object_id AND p.deleted_at IS NULL
        LEFT JOIN trip_rental_line l ON l.id = t.line_id
        LEFT JOIN trip_rental_contract k ON k.id = l.contract_id
        LEFT JOIN party_account a ON a.id = k.account_id
        LEFT JOIN party_contact c ON c.id = a.contact_id`,
      where: `t.kind IN (${ROAD})`,
      select: () => {
        const states = stateClauses(clock.today(), ROW_OWED);
        return `t.kind AS charge_kind, t.vehicle_id AS vehicle, ${plateSql("o.code")} AS plate,
          t.occurred_at AS occurred_at, t.amount AS amount, NULLIF(t.place, '') AS place,
          NULLIF(t.document_no, '') AS document_no, t.notified_on AS notified_on,
          t.due_on AS due_on, NULLIF(t.note, '') AS note, l.contract_id AS contract,
          k.code AS contract_code, c.name AS party_name, NULLIF(c.phone_e164, '') AS phone,
          TRIM(p.make || ' ' || p.model) AS vehicle_name,
          CASE t.status WHEN 'charged' THEN ${ROW_OPEN} WHEN 'disputed' THEN NULLIF(${ROW_OPEN}, 0) END AS "left", k.account_id AS customer,
          NULLIF(t.fee_amount, 0) AS fee_amount, t.amount + t.fee_amount AS total,
          CASE ${Object.entries(states)
            .map(([state, clause]) => `WHEN ${clause} THEN '${state}'`)
            .join(" ")} END AS state,
          t.line_id IS NOT NULL AS is_matched, t.status AS status, t.driver_notice_on AS driver_notice_on,
          NULLIF(t.driver_notice_to, '') AS driver_notice_to,
          NULLIF(t.waive_reason, '') AS waive_reason,
          ${KIND_LABEL} || ' · ' || ${plateSql("o.code")} AS title`;
      },
      booleans: ["is_matched"],
      read: ({ left, total }) => ({
        paid: left === null ? null : (total as number) - (left as number),
      }),
      name: "t.occurred_at",
      sorts: { due_on: "COALESCE(t.due_on, '9999-12-31')" },
      filters: {
        ...text.filter,
        state: (value) => {
          const states = stateClauses(clock.today());
          const sql = `(${(value as string[]).map((state) => states[state]).join(" OR ")})`;
          const binds = sql.split("?").length - 1;
          if (binds === 0) return { sql, params: [] };
          const { ids } = data.db.prepare(OWED_IDS).get() as { ids: string };
          return { sql, params: Array.from({ length: binds }, () => ids) };
        },
        kind: "t.kind",
        vehicle: "t.vehicle_id",
        matched: (value) => flagClause("(t.line_id IS NOT NULL)", value),
      },
      write: ({ value, previous }) => {
        if (
          previous !== null &&
          previous["status"] !== "unmatched" &&
          previous["status"] !== "matched"
        )
          throw tripError(
            "WRONG_STATUS",
            "Kiracıya yansıtılan ya da vazgeçilen kayıt değişmez."
          );
        const vehicle = value("vehicle") as string;
        const at = value("occurred_at") as string;
        return {
          kind: value("charge_kind"),
          vehicle_id: vehicle,
          occurred_at: at,
          amount: value("amount"),
          place: value("place") ?? "",
          document_no: value("document_no") ?? "",
          notified_on: value("notified_on"),
          due_on: value("due_on"),
          note: value("note") ?? "",
          ...(previous === null ? { source: "manual" } : {}),
          ...matchOf(vehicle, at),
        };
      },
      canRemove: (row) => {
        if (row["status"] === "charged" || row["status"] === "disputed")
          throw tripError(
            "CONFLICT",
            "Kiracıya yansıtılan kayıt silinmez; vazgeçebilirsiniz."
          );
      },
    });
    return { ...record, list: text.list(record.list) };
  };

  /** What a file would do: whose each row is, before anything is written. */
  const previewOf = (asked: RoadRequest) => {
    const { mapping, missing, rows } = road.preview(asked);
    const count = (state: RoadState): number =>
      rows.filter((row) => row.state === state).length;
    return {
      fields: ROAD_FIELDS[asked.file].map(({ key, label, required }) => ({
        key,
        label,
        required,
      })),
      mapping,
      missing,
      counts: {
        matched: count("matched"),
        office: count("office"),
        duplicate: count("duplicate"),
        failed: count("failed"),
      },
      rows: rows
        .toSorted(
          (one, other) =>
            STATE_ORDER[one.state] - STATE_ORDER[other.state] ||
            one.row - other.row
        )
        .slice(0, SHOWN_ROWS)
        .map((row) => omit(row, "values")),
    };
  };

  const waiting = (): Record<string, number> =>
    Object.fromEntries(
      (
        data.db
          .prepare(
            `SELECT status, COUNT(*) AS many FROM trip_chargeback
             WHERE status IN ${WAITING} AND kind IN (${ROAD}) AND deleted_at IS NULL
             GROUP BY status`
          )
          .all() as { status: string; many: number }[]
      ).map(({ status, many }) => [status, many])
    );
  hooks.today.push((today) => {
    const { matched = 0, unmatched = 0 } = waiting();
    const due = data.db
      .prepare(
        `SELECT t.id AS id, ${KIND_LABEL} AS kind, ${plateSql("o.code")} AS plate, t.due_on AS dueOn,
           t.amount + t.fee_amount AS amount
         FROM trip_chargeback t JOIN trip_vehicle v ON v.id = t.vehicle_id
         JOIN asset_object o ON o.id = v.object_id
         WHERE t.status IN ${WAITING} AND t.kind IN (${ROAD}) AND t.due_on <= ? AND t.deleted_at IS NULL
         ORDER BY t.due_on, t.id`
      )
      .all(addDays(today, 3)) as {
      id: string;
      kind: string;
      plate: string;
      dueOn: string;
      amount: number;
    }[];
    const items: TodayItem[] = [
      ...due.map(({ id: charge, kind, plate, dueOn, amount }) => ({
        group: "charges",
        id: charge,
        record: charge,
        title: `${kind} · ${plate}`,
        text:
          dueOn < today
            ? `Son günü ${dueOn.split("-").reverse().join(".")} geçti`
            : `Son günü ${dueOn.split("-").reverse().join(".")}`,
        amount,
        due: dueOn,
      })),
      ...(
        [
          ["unmatched", unmatched, "ceza ya da geçiş kiralamaya bağlanmadı"],
          ["matched", matched, "ceza ya da geçiş kiracıya yansıtılacak"],
        ] as const
      )
        .filter(([, many]) => many > 0)
        .map(([state, many, text]) => ({
          group: "charges",
          id: `charges:${state}`,
          record: state,
          title: `${many.toLocaleString("tr")} ${text}`,
          text: "",
          due: null,
          isList: true,
        })),
    ];
    return { figures: { unmatchedCharges: unmatched }, items };
  });

  return {
    ...bridge(CHARGEBACK, chargeRecord()),
    ...operationTable(operations, "charges", {
      "charges.import.preview": operation({
        input: request,
        run: previewOf,
      }),
      "charges.import": operation({
        input: request,
        undo: "Dosya içe alındı",
        run: (asked) => {
          const { mapping, missing, rows } = road.preview(asked);
          if (missing.length > 0)
            throw tripError(
              "INVALID",
              `Dosyada sütunu seçilmeyen alan var: ${missing.join(", ")}.`,
              "mapping"
            );
          const taken = rows.flatMap(({ values }) =>
            values === null ? [] : [values]
          );
          for (const values of taken) store.insert(values);
          road.remember(asked, mapping as ColumnMapping);
          return {
            created: taken.length,
            matched: taken.filter(({ line_id: line }) => line !== null).length,
            skipped: rows.length - taken.length,
          };
        },
      }),
      // A handover written later may be whose a toll was.
      "charges.match": operation({
        input: z.object({ charges: z.array(id).max(20_000).optional() }),
        undo: "Kayıtlar eşleştirildi",
        run: ({ charges: asked }) => {
          const wanted = new Set(asked);
          const rows = store
            .list({ where: `status = 'unmatched' AND kind IN (${ROAD})` })
            .filter(
              (row) => asked === undefined || wanted.has(row["id"] as string)
            );
          let matched = 0;
          for (const row of rows) {
            const found = matchOf(
              row["vehicle_id"] as string,
              row["occurred_at"] as string
            );
            if (found.line_id === null) continue;
            store.update(row["id"] as string, row["version"] as number, found);
            matched += 1;
          }
          return { matched, left: rows.length - matched };
        },
      }),
      "charges.charge": operation({
        input: z.object({
          charges: z.array(id).min(1).max(20_000),
          /** What the company adds for its work, to those the regulation does not hold for. */
          fee: z.number().int().min(0).max(10_000_000).default(0),
        }),
        write: true,
        run: ({ charges: asked, fee }) => {
          for (const charge of asked) charges.charge(charge, fee);
          const rows = asked.map((charge) => charges.need(charge));
          const rentals = new Set(
            rows.map(
              ({ line_id: line }) => charges.contractOf(line as string).id
            )
          );
          const invoices = [...rentals].flatMap((contract) => {
            const invoice = draftInvoice(world, {
              type: TRIP_RECORD_TYPES.contract,
              id: contract,
            });
            return invoice === null ? [] : [invoice.id];
          });
          return {
            charged: rows.length,
            total: rows.reduce(
              (sum, { amount, fee_amount: added }) => sum + amount + added,
              0
            ),
            /** Those the fee was not written to: a consumer pays none (md. 13/7). */
            withoutFee:
              fee === 0
                ? 0
                : rows.filter(({ fee_amount: added }) => added === 0).length,
            invoices: invoices.length,
          };
        },
      }),
      // The letter that asks for the fine to be written to its driver (2918 md. 116).
      "charges.driverNotice": operation({
        input: z.object({
          charge: id,
          office: z
            .string()
            .trim()
            .min(1, "Yazının gideceği kurumu yazın.")
            .max(200),
        }),
        write: true,
        run: ({ charge, office }) => {
          const row = charges.need(charge);
          if (row.kind !== "traffic_fine")
            throw tripError(
              "WRONG_STATUS",
              "Bildirim yazısı yalnız trafik cezasında basılır."
            );
          if (row.line_id === null)
            throw tripError(
              "WRONG_STATUS",
              "Bu ceza bir kiralamaya bağlı değil; yazıda kiracı yazar."
            );
          const { account_id: account } = charges.contractOf(row.line_id);
          if (!world.record(CUSTOMER.id).get(account)?.["address"])
            throw tripError(
              "INVALID",
              "Kiracının adresi yazılmamış; ceza ancak tebligata uygun adresle kiracıya yazılır (2918 md. 116)."
            );
          store.update(charge, row.version, {
            driver_notice_on: clock.today(),
            driver_notice_to: office,
          });
        },
      }),
      // An objection keeps the debt where it is until it is answered.
      "charges.dispute": operation({
        input: z.object({
          charge: id,
          isOpen: z.boolean(),
          note: z.string().trim().max(500).default(""),
        }),
        undo: "İtiraz yazıldı",
        run: ({ charge, isOpen, note }) => {
          const row = charges.need(charge);
          if (row.status !== (isOpen ? "charged" : "disputed"))
            throw tripError(
              "WRONG_STATUS",
              isOpen
                ? "İtiraz, kiracıya yansıtılan kayda yazılır."
                : "Bu kayıtta açık itiraz yok."
            );
          store.update(charge, row.version, {
            status: isOpen ? "disputed" : "charged",
            ...(note === "" ? {} : { note }),
          });
        },
      }),
      "charges.waive": operation({
        input: z.object({ charges: z.array(id).min(1).max(20_000), reason }),
        write: true,
        run: ({ charges: asked, reason: why }) => {
          for (const charge of asked) charges.waive(charge, why);
        },
      }),
    }),
  };
};

export { chargesModule };
