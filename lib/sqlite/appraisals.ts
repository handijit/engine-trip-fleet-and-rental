import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { uniqueKey } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import type { ObjectId } from "@handijitcom/domain-asset";
import { formatPlate, plateKey } from "@handijitcom/domain-vehicle";
import type { DamageMarkInput } from "@handijitcom/domain-vehicle";
import {
  APPRAISAL,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { addDays } from "@handijitcom/date";
import { z } from "zod";

import { accountName, accountPhone } from "./account";
import { damageMark, id } from "./input";
import { TRIP_TABLE } from "./schema";
import { plateSql } from "./vehicle-card";
import { EVERY_ROW } from "./search";
import type { TripWorld } from "./world";

/** The days before an offer's end when Bugün says so. */
const WARN_DAYS = 3;
/** The sale an appraised vehicle is taken in part payment of. */
const DEAL = `(SELECT d.id FROM trip_deal d WHERE d.tradein_appraisal_id = t.id
  AND d.stage <> 'cancelled' AND d.deleted_at IS NULL)`;

/** A mark of an appraisal's sketch, whole: it is drawn from the form before it is on a vehicle. */
const finding = damageMark.omit({ id: true, version: true }).extend({
  size: z.string().nullable().default(null),
  point: damageMark.shape.point.default(null),
  thicknessUm: z.number().int().nullable().default(null),
  note: z.string().max(500).default(""),
});

/** What the stock and the sales do with an appraisal. */
type Appraisals = {
  readonly need: (id: string) => RecordServiceRow;
  /** Its vehicle came into the stock: the findings are the vehicle's from now on. */
  readonly accept: (id: string, objectId: string) => void;
  /** The vehicle did not come after all: the offer stands as it did. */
  readonly reopen: (id: string) => void;
};

const createAppraisals = (world: TripWorld): Appraisals => {
  const { data, services } = world;
  const store = createStore(data, TRIP_TABLE.appraisal);
  const need = (appraisal: string): RecordServiceRow => {
    const row = world.record(APPRAISAL.id).get(appraisal);
    if (row === null)
      throw tripError("NOT_FOUND", "Değerlendirme bulunamadı.", "appraisal");
    return row;
  };
  return {
    need,
    accept: (appraisal, objectId) => {
      const row = need(appraisal);
      if (row["status"] !== "open")
        throw tripError(
          "WRONG_STATUS",
          "Bu değerlendirme sonuçlanmış.",
          "appraisal"
        );
      const source = { type: TRIP_RECORD_TYPES.appraisal, id: appraisal };
      const { damage } = services.cars;
      const isWritten = damage
        .list({ objectId: objectId as ObjectId, withClosed: true })
        .some((mark) => mark.source.id === appraisal);
      if (!isWritten)
        damage.record({
          objectId: objectId as ObjectId,
          source,
          marks: (
            JSON.parse(
              row["findings_json"] as string
            ) as readonly DamageMarkInput[]
          ).map((mark) => ({ ...mark, id: null })),
        });
      store.update(appraisal, row.version, {
        status: "accepted",
        object_id: objectId,
      });
    },
    reopen: (appraisal) => {
      store.update(appraisal, need(appraisal).version, {
        status: "open",
        object_id: null,
      });
    },
  };
};

const appraisalRecord = (world: TripWorld): RecordService => {
  const { clock, data } = world;
  const sequences = createSequences(data);
  const state =
    (): string => `CASE WHEN t.status = 'open' AND t.valid_until < '${clock.today()}'
    AND ${DEAL} IS NULL THEN 'expired' ELSE t.status END`;
  return tableRecord(data, {
    table: TRIP_TABLE.appraisal,
    select: () => `t.code AS code, t.account_id AS customer,
      ${accountName("t.account_id")} AS customer_name, ${accountPhone("t.account_id")} AS phone, t.purpose AS purpose,
      NULLIF(${plateSql("t.plate_key")}, '') AS plate, NULLIF(t.vin, '') AS vin, t.make AS make,
      t.model AS model, t.model_year AS model_year, t.km AS km, NULLIF(t.body, '') AS body,
      NULLIF(t.findings_json, '[]') AS findings, t.findings_json AS findings_json, t.asked_price AS asked_price,
      t.offered_price AS offered_price, t.valid_until AS valid_until, t.appraised_on AS appraised_on, NULLIF(t.note, '') AS note,
      TRIM(t.make || ' ' || t.model || ' ' || COALESCE(t.model_year, '')) AS title,
      t.status AS status, ${state()} AS state, ${DEAL} AS deal,
      (SELECT s.id FROM trip_stock_vehicle s WHERE s.appraisal_id = t.id AND s.deleted_at IS NULL)
        AS stock_vehicle`,
    // Found by what its box says: the plate as it is written too ("34 abc 123"), and whose it is.
    search: `(t.search || ' ' || ${plateSql("t.plate_key")} || ' ' || COALESCE((SELECT c.search
      FROM party_contact c JOIN party_account a ON a.contact_id = c.id WHERE a.id = t.account_id), ''))`,
    name: "t.created_at",
    sorts: {
      code: "t.code",
      plate: "t.plate_key",
      offered_price: "COALESCE(t.offered_price, 0)",
      valid_until: "t.valid_until",
    },
    filters: {
      state: (value) => ({
        sql: `(${state()}) IN (${(value as string[]).map(() => "?").join(",")})`,
        params: value as string[],
      }),
      purpose: "t.purpose",
      customer: "t.account_id",
    },
    write: ({ value, previous }) => {
      if (previous !== null && previous["status"] !== "open")
        throw tripError(
          "WRONG_STATUS",
          "Sonuçlanan değerlendirme değişmez; yenisini açın."
        );
      const findings = z
        .array(finding)
        .max(100)
        .safeParse(JSON.parse((value("findings") ?? "[]") as string));
      if (!findings.success)
        throw tripError("INVALID", "Hasar krokisi okunamadı.", "findings");
      const plate = (value("plate") ?? "") as string;
      const code =
        (previous?.["code"] as string | undefined) ??
        sequences.next("trip.appraisal", { prefix: "DG-", width: 6 }).text;
      return {
        code,
        code_key: uniqueKey(code),
        account_id: value("customer"),
        purpose: value("purpose"),
        plate_key: plate === "" ? "" : plateKey(plate),
        vin: value("vin") ?? "",
        make: value("make"),
        model: value("model"),
        model_year: value("model_year"),
        km: value("km"),
        body: value("body") ?? "",
        findings_json: findings.data,
        asked_price: value("asked_price"),
        offered_price: value("offered_price"),
        valid_until: value("valid_until"),
        ...(previous === null ? { appraised_on: clock.today() } : {}),
        status: "open",
        note: value("note") ?? "",
      };
    },
    canRemove: (row) => {
      if (row["status"] === "accepted" || row["deal"] !== null)
        throw tripError(
          "CONFLICT",
          "Stoğa alınan ya da bir satışta takas olan değerlendirme silinmez."
        );
    },
  });
};

const appraisalOperations = (
  world: TripWorld,
  { need }: Appraisals
): OperationTable => {
  const { bridge, data, hooks, operations } = world;
  const store = createStore(data, TRIP_TABLE.appraisal);
  const rows = (filters: Readonly<Record<string, unknown>>, search = "") =>
    world.record(APPRAISAL.id).list({
      search,
      filters: filters as never,
      sort: { field: "valid_until", direction: "desc" },
      offset: 0,
      limit: EVERY_ROW,
    }).rows;

  hooks.today.push((today) => ({
    items: rows({ state: ["open"] })
      .filter(
        (row) =>
          row["deal"] === null &&
          (row["valid_until"] as string) <= addDays(today, WARN_DAYS)
      )
      .map((row) => ({
        group: "appraisals",
        id: row.id,
        record: row.id,
        // Named as its page is headed: by the plate, or by the vehicle that has none.
        title: `${String(row["plate"] ?? row["title"])} · ${String(row["customer_name"])}`,
        text: `${row["offered_price"] === null ? "Değerlendirme" : "Verilen değer"} ${
          row["valid_until"] === today
            ? "bugün geçerliliğini yitiriyor"
            : `${(row["valid_until"] as string).split("-").reverse().join(".")} gününe kadar geçerli`
        }`,
        ...(row["offered_price"] === null
          ? {}
          : { amount: row["offered_price"] as number }),
        due: row["valid_until"] as string,
      })),
  }));

  return {
    ...bridge(APPRAISAL, appraisalRecord(world)),
    ...operationTable(operations, "stock", {
      // What the same plate was worth before, whoever brought it.
      "stock.appraisal.history": operation({
        input: z.object({
          plate: z.string().trim().min(1),
          except: id.nullable().default(null),
        }),
        run: ({ plate, except }) =>
          data.db
            .prepare(
              `SELECT t.id AS id, t.code AS code, ${accountName("t.account_id")} AS customer,
                 t.offered_price AS offered, t.km AS km, t.status AS status,
                 t.appraised_on AS day
               FROM trip_appraisal t WHERE t.plate_key = ? AND t.id <> ? AND t.deleted_at IS NULL
               ORDER BY t.created_at DESC LIMIT 20`
            )
            .all(plateKey(formatPlate(plate)), except ?? ""),
      }),
      "stock.appraisal.reject": operation({
        input: z.object({
          appraisal: id,
          note: z.string().trim().max(300).default(""),
        }),
        undo: "Değerlendirme reddedildi",
        run: ({ appraisal, note }) => {
          const row = need(appraisal);
          if (row["status"] !== "open" || row["deal"] !== null)
            throw tripError(
              "WRONG_STATUS",
              "Sonuçlanan ya da bir satışta takas olan değerlendirme reddedilmez."
            );
          store.update(appraisal, row.version, {
            status: "rejected",
            ...(note === ""
              ? {}
              : { note: [row["note"], note].filter(Boolean).join(" · ") }),
          });
        },
      }),
    }),
  };
};

export type { Appraisals };
export { appraisalOperations, createAppraisals };
