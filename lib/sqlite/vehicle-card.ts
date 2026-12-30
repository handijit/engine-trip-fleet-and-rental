import type { DatabaseSync } from "node:sqlite";

import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { ObjectId, ReadingId } from "@handijitcom/domain-asset";
import { formatPlate, plateKey } from "@handijitcom/domain-vehicle";
import type { Vehicle, VehicleBody } from "@handijitcom/domain-vehicle";
import {
  TRIP_RECORD_TYPES,
  tripError,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { TRIP_TABLE } from "./schema";
import type { TripServices } from "./services";

/** A record's field after its save: the value given, else the stored one, else null. */
type Value = (field: string) => unknown;

/** A vehicle by the ids its rows are named with. */
type VehicleKeys = { readonly vehicleId: string; readonly objectId: string };

/**
 * A vehicle's card, the same for a rental's and a stock's: the object in the registry (plate,
 * chassis number, km), domain-vehicle's profile and the engine's row (`trip_vehicle`).
 */
type VehicleCards = {
  /** Adds (`stored` null) or changes a card; `row` is what the record keeps in `trip_vehicle`. */
  readonly save: (
    value: Value,
    stored: (VehicleKeys & { readonly version?: number }) | null,
    row?: Row,
    /** The km written is right as it is: one before it was a slip of the hand. */
    isKmRight?: boolean
  ) => VehicleKeys;
  /** Writes the km a vehicle really has: readings above it are cancelled, a sudden one is confirmed. */
  readonly correctKm: (objectId: string, km: number) => void;
  /** Removes the card with its object; the caller has asked whether it is in use. */
  readonly remove: (keys: VehicleKeys) => void;
  readonly keysOf: (vehicleId: string) => VehicleKeys;
  /** The vehicle a plate is of, or null. */
  readonly byPlate: (plate: string) => VehicleKeys | null;
  readonly profile: (objectId: string) => Vehicle;
};

/** The last reading of an object that counts. */
const kmSqlOf = (
  object: string
): string => `(SELECT m.value FROM asset_meter_reading m
  WHERE m.object_id = ${object} AND m.kind = 'reading' AND m.voided_by IS NULL
    AND m.deleted_at IS NULL AND (m.flag IS NULL OR m.confirmed_by IS NOT NULL)
  ORDER BY m.read_at DESC, m.created_at DESC LIMIT 1)`;
/** The same over an object `o`. */
const KM_SQL = kmSqlOf("o.id");

/** A card's rows beside a table `t` with an `object_id`, and its fields as the records name them. */
const CARD_JOINS = `JOIN asset_object o ON o.id = t.object_id
  JOIN vehicle_profile p ON p.object_id = t.object_id AND p.deleted_at IS NULL`;
/** A plate as it is shown ("34 ABC 123"), from the key its object keeps (`registerPlate`). */
const plateSql = (column: string): string => `trip_plate(${column})`;
const registerPlate = (db: DatabaseSync): void => {
  db.function("trip_plate", { deterministic: true }, (code) =>
    formatPlate(String(code))
  );
};
const cardSelect = (vehicle: string): string => `${plateSql("o.code")} AS plate,
  p.plate_kind = 'other' AS is_foreign_plate, p.make AS make, p.model AS model,
  p.model_year AS model_year, o.second_code AS vin, NULLIF(p.color, '') AS color,
  p.body_type AS body, NULLIF(${vehicle}.fuel, '') AS fuel,
  NULLIF(${vehicle}.transmission, '') AS transmission,
  p.inspection_due_on AS inspection_on, p.traffic_insurance_ends_on AS insurance_on,
  p.casco_ends_on AS casco_on, ${KM_SQL} AS km,
  TRIM(p.make || ' ' || p.model || ' ' || COALESCE(p.model_year, '')) AS title`;
const text = (value: unknown): string => (value ?? "") as string;

/**
 * The words a card is found by, kept in the vehicle's row so that a search reads one column: the
 * plate as it is written and as it is said ("34 abc 123"), the chassis number and its last six,
 * the make, the model, the year and the colour.
 */
const cardWords = (value: Value): string => {
  const vin = text(value("vin"));
  return [
    plateKey(text(value("plate"))),
    formatPlate(text(value("plate"))),
    vin,
    vin.slice(-6),
    ...["make", "model", "model_year", "color"].map((field) =>
      String(value(field) ?? "")
    ),
  ].join(" ");
};

/**
 * What a vehicle cannot be removed from under, each with what the user reads. Only a card opened by
 * mistake goes, and then it never was: a booking or a sale cancelled since is a use all the same.
 */
const USES: readonly (readonly [string, string])[] = [
  ["trip_rental_line WHERE vehicle_id = ?1", "Kiralaması"],
  ["trip_reservation WHERE vehicle_id = ?1", "Rezervasyonu"],
  ["trip_chargeback WHERE vehicle_id = ?1", "Cezası ya da geçişi"],
  ["trip_vehicle_expense WHERE object_id = ?2", "Masrafı"],
  ["trip_stock_vehicle WHERE object_id = ?2", "Stok kaydı"],
  ["trip_vehicle WHERE id = ?1 AND status = 'maintenance'", "Bakımı"],
  // A plan taken away leaves what was done by it, shown nowhere from then on.
  [
    `asset_plan_completion WHERE kind = 'done' AND rule_id IN
      (SELECT id FROM asset_plan_rule WHERE object_id = ?2 AND deleted_at IS NULL)`,
    "Bakımı",
  ],
  ["asset_plan_rule WHERE object_id = ?2", "Bakım planı"],
  // An appraisal's own marks go with it. The `+` keeps to the vehicle's index: the type is every mark's.
  [
    `vehicle_damage_mark WHERE object_id = ?2 AND +source_type = '${TRIP_RECORD_TYPES.vehicle}'`,
    "Hasar kaydı",
  ],
  [
    `attachment_document WHERE entity_type = '${TRIP_RECORD_TYPES.vehicle}' AND entity_id = ?1`,
    "Belgesi",
  ],
];

/** What is written on a vehicle, in the user's words; null when nothing is. */
const vehicleUse = (
  { db }: Pick<DataContext, "db">,
  { vehicleId, objectId }: VehicleKeys
): string | null =>
  USES.find(
    ([from]) =>
      db
        .prepare(`SELECT 1 FROM ${from} AND deleted_at IS NULL AND ?1 <> ?2`)
        .get(vehicleId, objectId) !== undefined
  )?.[1] ?? null;

/** Whether a sale names the stock vehicle, a cancelled one too: its page still reads the vehicle. */
const hasDeal = (
  { db }: Pick<DataContext, "db">,
  stockVehicle: string
): boolean =>
  db
    .prepare(
      "SELECT 1 FROM trip_deal WHERE stock_vehicle_id = ? AND deleted_at IS NULL"
    )
    .get(stockVehicle) !== undefined;

/** Days a vehicle was not the house's; `to` is the day it came back. */
type Sold = { readonly from: string; readonly to: string | null };

/**
 * What a new state writes on a vehicle's row: the day it is sold and the day it comes back are
 * kept, so that the days behind count it as they did.
 */
const withStatus = (kept: Row | undefined, status: string, on: string): Row => {
  const spans = JSON.parse((kept?.["sold_json"] ?? "[]") as string) as Sold[];
  const last = spans.at(-1);
  const wasSold = last?.to === null;
  if (wasSold === (status === "sold")) return { status };
  return {
    status,
    sold_json: JSON.stringify(
      wasSold
        ? [...spans.slice(0, -1), { from: last.from, to: on }]
        : [...spans, { from: on, to: null }]
    ),
  };
};

const createVehicleCards = (
  data: DataContext,
  { assets, cars }: Pick<TripServices, "assets" | "cars">,
  today: () => string
): VehicleCards => {
  const store = createStore(data, TRIP_TABLE.vehicle);
  const typeId = (): ReturnType<typeof cars.vehicles.defineType>["id"] =>
    cars.vehicles.defineType().id;
  const profile = (objectId: string): Vehicle =>
    cars.vehicles.byObject(objectId as ObjectId) as Vehicle;
  const rowOf = (objectId: string): Row | undefined =>
    store.list({ where: "object_id = ?", params: [objectId] })[0];

  /** The km written on a card: a reading of now, refused when it cannot be one. */
  const readKm = (objectId: ObjectId, km: number | null): void => {
    const last = assets.meters.last(objectId);
    if (km === null || last?.value === km) return;
    const { flag } = assets.meters.post({ objectId, value: km });
    if (flag !== null)
      throw tripError(
        "INVALID",
        flag === "fast"
          ? "Km son okumaya göre çok hızlı artmış; doğruysa Diğer işlemler'deki “Km yaz” ile girip onaylayın."
          : `Son okunan km ${(last as { value: number }).value.toLocaleString("tr")}; yeni km bundan küçük olamaz. Eskisi yanlışsa Bakım sekmesinden iptal edin.`,
        "km"
      );
  };

  const correctKm = (objectId: ObjectId, km: number): void => {
    const last = assets.meters.last(objectId);
    if (last?.value === km) return;
    if (last !== null && last.value > km)
      for (const { id } of data.db
        .prepare(
          `SELECT id FROM asset_meter_reading WHERE object_id = ? AND kind = 'reading' AND value > ?
             AND voided_by IS NULL AND deleted_at IS NULL ORDER BY read_at DESC, created_at DESC, id DESC`
        )
        .all(objectId, km) as { id: string }[])
        assets.meters.void(id as ReadingId, "Km düzeltildi");
    if (assets.meters.last(objectId)?.value === km) return;
    const { id, flag } = assets.meters.post({ objectId, value: km });
    if (flag !== null) assets.meters.confirm(id as ReadingId);
  };

  return {
    correctKm: (objectId, km) => correctKm(objectId as ObjectId, km),
    save: (value, stored, row = {}, isKmRight = false) => {
      const card = stored === null ? null : profile(stored.objectId);
      cars.vehicles.save({
        ...(card === null
          ? { id: null, typeId: typeId() }
          : { id: card.id, version: card.version }),
        plate: value("plate") as string,
        plateKind: value("is_foreign_plate") === true ? "other" : "tr",
        vin: value("vin") as string | null,
        name: `${text(value("make"))} ${text(value("model"))}`,
        make: value("make") as string,
        model: value("model") as string,
        modelYear: value("model_year") as number | null,
        color: text(value("color")),
        bodyType: value("body") as VehicleBody | null,
        inspectionDueOn: value("inspection_on") as string | null,
        trafficInsuranceEndsOn: value("insurance_on") as string | null,
        cascoEndsOn: value("casco_on") as string | null,
      });
      const objectId =
        stored?.objectId ??
        (cars.vehicles.findByPlate(value("plate") as string) as Vehicle)
          .objectId;
      const km = value("km") as number | null;
      if (isKmRight && km !== null) correctKm(objectId as ObjectId, km);
      else readKm(objectId as ObjectId, km);
      const kept = rowOf(objectId);
      const columns = {
        fuel: text(value("fuel")),
        transmission: text(value("transmission")),
        card_words: cardWords(value),
        ...row,
        ...withStatus(
          kept,
          (row["status"] ?? kept?.["status"]) as string,
          today()
        ),
      };
      const saved =
        kept === undefined
          ? store.insert({
              object_id: objectId,
              ...columns,
            })
          : store.update(
              kept["id"] as string,
              stored?.version ?? (kept["version"] as number),
              columns
            );
      return { vehicleId: saved["id"] as string, objectId };
    },
    remove: ({ vehicleId, objectId }) => {
      const card = profile(objectId);
      store.remove(vehicleId, store.require(vehicleId)["version"] as number);
      cars.vehicles.remove(card.id, card.version);
    },
    keysOf: (vehicleId) => ({
      vehicleId,
      objectId: store.require(vehicleId)["object_id"] as string,
    }),
    byPlate: (plate) => {
      const card = cars.vehicles.findByPlate(plate);
      return card === null
        ? null
        : {
            vehicleId: rowOf(card.objectId)?.["id"] as string,
            objectId: card.objectId,
          };
    },
    profile,
  };
};

export type { Value, VehicleCards, VehicleKeys };
export {
  CARD_JOINS,
  cardSelect,
  createVehicleCards,
  hasDeal,
  KM_SQL,
  kmSqlOf,
  plateSql,
  registerPlate,
  vehicleUse,
  withStatus,
};
