import {
  CHANNELS,
  CHARGE_KINDS,
  CHARGE_STATES,
  DEPOSIT_KIND_OPTIONS,
  DEPOSIT_STATES,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { FilterValues, ReportDefinition } from "@handijitcom/report";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";

import { accountName } from "./account";
import {
  CARD,
  choices,
  oncePerRequest,
  quoted,
  TITLE,
  words,
} from "./report-parts";
import { plateSql } from "./vehicle-card";
import {
  CHARGE_INCOME,
  IS_CHARGED,
  IS_UNCHARGED,
  LIVE_DEBT,
  minutesSql,
  RENT_DEBTS,
} from "./vehicle-money";

type Range = { readonly from: string | null; readonly to: string | null };

/** The first day anything was rented; today when nothing was. */
const firstDay = (today: string): string =>
  `COALESCE((SELECT substr(MIN(l.starts_at), 1, 10) FROM trip_rental_line l
    WHERE l.deleted_at IS NULL AND l.status IN ('out', 'returned', 'swapped')), '${today}')`;

/** Minutes as whole days: the days shown and the share worked out of them are the same number. */
const daysSql = (minutes: string): string =>
  `CAST(ROUND(${minutes} / 1440.0) AS INTEGER)`;

/** When the renter took it: a vehicle fetched late waits at the house until then. */
const GIVEN_AT = `COALESCE((SELECT h.at FROM trip_handover h WHERE h.line_id = l.id AND h.kind = 'out'
  AND h.deleted_at IS NULL), l.starts_at)`;
/**
 * The day a vehicle joined the fleet: the one it was written on, the first ones from the start,
 * and no later than its first rental.
 */
const CAME_ON = `MIN(CASE report_day(v.created_at) WHEN MIN(report_day(v.created_at)) OVER () THEN ''
    ELSE report_day(v.created_at) END,
  COALESCE((SELECT substr(MIN(l.starts_at), 1, 10) FROM trip_rental_line l WHERE l.vehicle_id = v.id
    AND l.deleted_at IS NULL AND l.status IN ('out', 'returned', 'swapped')), '9'))`;

/**
 * How full the fleet was: the time the vehicles were with a renter over the time asked about, up
 * to the end of today. A period without a start opens on the first rental.
 */
const occupancy = (today: () => string): ReportDefinition => ({
  id: "occupancy",
  group: "rental",
  title: "Doluluk",
  description:
    "Her aracın ya da sınıfın kirada geçen günü ve doluluğu; bugünden sonrası sayılmaz.",
  keywords: "doluluk kiralanan gün boş araç sınıf",
  source: (values: FilterValues) => {
    const period = (values["period"] ?? { from: null, to: null }) as Range;
    const now = today();
    const last = period.to === null || period.to > now ? now : period.to;
    const isByClass = values["by"] === "class";
    const until = `${addDays(last, 1)}T00:00`;
    const rented = daysSql(`(SELECT COALESCE(SUM(${minutesSql(
      `MAX(${GIVEN_AT}, f.from_at)`,
      `MIN(COALESCE(l.returned_at, '${until}'), '${until}')`
    )}), 0) FROM trip_rental_line l WHERE l.vehicle_id = t.id AND l.deleted_at IS NULL
      AND l.status IN ('out', 'returned', 'swapped'))`);
    /** The day after the last one asked about. */
    const end = addDays(last, 1);
    const wholeDays = (from: string, to: string): string =>
      `MAX(0, CAST(julianday(${to}) - julianday(${from}) AS INTEGER))`;
    // The day it is sold is still its own; from the next one on it is not the house's.
    const sold = `(SELECT COALESCE(SUM(${wholeDays(
      "MAX(date(s.value ->> 'from', '+1 day'), f.from_on)",
      `MIN(COALESCE(s.value ->> 'to', '${end}'), '${end}')`
    )}), 0) FROM json_each(t.sold_json) s)`;
    return {
      sql: `SELECT id, plate, plate_sort, title, class_name, rentals, vehicles,
          rented AS rented_days, whole AS days,
          CASE WHEN whole = 0 THEN 0 ELSE CAST(ROUND(rented * 10000.0 / whole) AS INTEGER) END AS occupancy
        FROM (SELECT ${isByClass ? "class_id" : "id"} AS id,
            ${isByClass ? "'' AS plate, class_name AS plate_sort, '' AS title" : "plate, plate_sort, title"},
            class_name, SUM(rentals) AS rentals, COUNT(*) AS vehicles, SUM(rented) AS rented, SUM(whole) AS whole
          FROM (SELECT t.id AS id, t.class_id AS class_id, ${plateSql("o.code")} AS plate,
              o.code_key AS plate_sort, ${TITLE} AS title, c.name AS class_name, ${rented} AS rented,
              ${wholeDays("f.from_on", `'${end}'`)} - ${sold} AS whole,
              f.from_at >= '${until}' AND t.status <> 'sold' AS is_ahead,
              (SELECT COUNT(*) FROM trip_rental_line l WHERE l.vehicle_id = t.id AND l.deleted_at IS NULL
                AND l.status IN ('out', 'returned', 'swapped') AND ${GIVEN_AT} < '${until}'
                AND COALESCE(l.returned_at, '${until}') > f.from_at) AS rentals
            FROM trip_vehicle t ${CARD} JOIN trip_vehicle_class c ON c.id = t.class_id
            JOIN (SELECT id, from_at, MAX(substr(from_at, 1, 10), came_on) AS from_on
              FROM (SELECT v.id AS id, COALESCE(?, ${firstDay(now)}) || 'T00:00' AS from_at,
                  ${CAME_ON} AS came_on
                FROM trip_vehicle v WHERE v.deleted_at IS NULL AND v.class_id IS NOT NULL)) f ON f.id = t.id)
          WHERE whole > 0 OR rentals > 0 OR is_ahead
          GROUP BY ${isByClass ? "class_id" : "id"})`,
      params: [period.from],
    };
  },
  rowKey: "id",
  columns: [
    { key: "class_name", label: "Sınıf", kind: "text" },
    { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
    { key: "title", label: "Araç", kind: "text" },
    { key: "vehicles", label: "Araç sayısı", kind: "integer", total: "sum" },
    { key: "rentals", label: "Kiralama", kind: "integer", total: "sum" },
    {
      key: "rented_days",
      label: "Kiradaki gün",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "days", label: "Toplam gün", kind: "integer", total: "sum" },
    { key: "occupancy", label: "Doluluk", kind: "pct", sort: true },
  ],
  filters: [
    { key: "period", label: "Tarih", type: "dateRange", default: "month" },
    {
      key: "by",
      label: "Döküm",
      type: "choice",
      options: [
        { value: "vehicle", label: "Araca göre" },
        { value: "class", label: "Sınıfa göre" },
      ],
      default: "vehicle",
    },
  ],
  sort: { key: "occupancy", direction: "desc" },
});

/**
 * A field of what a contract's rent was changed to on the day `r` is of. A contract that was never
 * changed again has one entry or none: it is read without going through a list.
 */
const ofChange = (field: string, otherwise: string): string =>
  `CASE WHEN json_array_length(k.rent_json) > 1 THEN COALESCE((SELECT json_extract(x.value, '$.${field}')
      FROM json_each(k.rent_json) x WHERE json_extract(x.value, '$.on') = r.day), ${otherwise})
    WHEN json_extract(k.rent_json, '$[0].on') = r.day THEN COALESCE(json_extract(k.rent_json, '$[0].${field}'), ${otherwise})
    ELSE ${otherwise} END`;
/** What a day's change of a short contract's debt had of the extras; a long one's month has them inside. */
const EXTRAS = `(${ofChange("extras", "0")})`;
/** Why the price was given by hand: of the change it was given at, or of a long one's months. */
const PRICE_REASON = `CASE WHEN k.kind = 'short' THEN ${ofChange("reason", "''")}
  WHEN k.price_manual = 1 THEN k.manual_reason ELSE '' END`;
const DRIVER_REASON = `COALESCE((SELECT group_concat(d.override_reason, ' · ') FROM trip_rental_driver d
  WHERE d.contract_id = k.id AND d.deleted_at IS NULL AND d.override_reason <> ''), '')`;
const CHANNEL = `COALESCE((SELECT ${words("b.channel", CHANNELS)} FROM trip_reservation b
  WHERE b.contract_id = k.id AND b.deleted_at IS NULL LIMIT 1), 'Doğrudan')`;

/** What an income row shows, each an SQL expression; a reason only where one can be. */
type IncomeRow = {
  readonly id: string;
  /** A column, so that its days are read by an index. */
  readonly day: string;
  readonly code: string;
  readonly customer: string;
  readonly class_name: string;
  readonly channel: string;
  readonly item: string;
  readonly amount: string;
  readonly price_reason?: string;
  readonly driver_reason?: string;
};
/**
 * One of the income's queries. Every query gives each column the same type: SQLite reads queries
 * side by side, each by its days, only when their types agree; an expression has none of its own.
 */
const incomeQuery = (
  { day, amount, ...row }: IncomeRow,
  from: string
): string => {
  const texts = { price_reason: "''", driver_reason: "''", ...row };
  return `SELECT ${day} AS day, CAST(${amount} AS INTEGER) AS amount,
    ${Object.entries(texts)
      .sort(([one], [other]) => (one < other ? -1 : 1))
      .map(([name, sql]) => `CAST(${sql} AS TEXT) AS ${name}`)
      .join(", ")},
    CAST(${texts.price_reason} <> '' OR ${texts.driver_reason} <> '' AS INTEGER) AS has_reason
  FROM ${from}`;
};
const OF_CONTRACT = {
  code: "k.code",
  customer: accountName("k.account_id"),
  class_name:
    "(SELECT c.name FROM trip_vehicle_class c WHERE c.id = json_extract(k.price_json, '$.vehicleClass'))",
  channel: CHANNEL,
};
/** A charge's contract `k`, read only when it is shown: the totals ask nothing of it. */
const ofContract = (
  field: string
): string => `(SELECT ${field} FROM trip_rental_line l
  JOIN trip_rental_contract k ON k.id = l.contract_id WHERE l.id = h.line_id)`;

const OF_CHARGE = {
  code: ofContract(OF_CONTRACT.code),
  customer: ofContract(OF_CONTRACT.customer),
  class_name: ofContract(OF_CONTRACT.class_name),
  channel: ofContract(OF_CONTRACT.channel),
};
const chargesOf = (which: string): string => `trip_chargeback h
  WHERE h.line_id IS NOT NULL AND ${CHARGE_INCOME} > 0 AND ${which}`;
/** What came in, a query a kind: the page is read from the newest day and stops when it is full. */
const INCOME: readonly string[] = [
  ...RENT_DEBTS.flatMap((debts) => {
    const from = `(${debts}) r JOIN trip_rental_contract k ON k.id = r.contract_id`;
    return [
      incomeQuery(
        {
          ...OF_CONTRACT,
          id: "r.id",
          day: "r.day",
          item: "CASE WHEN k.status = 'cancelled' THEN 'İptal bedeli' ELSE 'Kira' END",
          amount: `r.amount - ${EXTRAS}`,
          price_reason: PRICE_REASON,
          driver_reason: DRIVER_REASON,
        },
        from
      ),
      incomeQuery(
        {
          ...OF_CONTRACT,
          id: "r.id || ':extras'",
          day: "r.day",
          item: "'Ek kalem'",
          amount: EXTRAS,
        },
        `${from} WHERE ${EXTRAS} <> 0`
      ),
    ];
  }),
  incomeQuery(
    {
      ...OF_CHARGE,
      id: "h.id",
      day: "h.charged_on",
      item: "'Yansıtma'",
      amount: CHARGE_INCOME,
    },
    chargesOf(IS_CHARGED)
  ),
  incomeQuery(
    {
      ...OF_CHARGE,
      id: "h.id || ':off'",
      day: "h.uncharged_on",
      item: "'Yansıtma'",
      amount: `-(${CHARGE_INCOME})`,
    },
    chargesOf(IS_UNCHARGED)
  ),
  incomeQuery(
    {
      id: "m.id",
      day: "m.date",
      code: "b.code",
      customer: accountName("m.account_id"),
      class_name:
        "(SELECT c.name FROM trip_vehicle_class c WHERE c.id = b.class_id)",
      channel: words("b.channel", CHANNELS),
      item: "'İptal bedeli'",
      amount: "m.amount",
    },
    `party_movement m JOIN trip_reservation b ON b.id = m.source_id
    WHERE m.source_type = '${TRIP_RECORD_TYPES.reservation}' AND ${LIVE_DEBT}`
  ),
];
const ITEMS = ["Kira", "Ek kalem", "Yansıtma", "İptal bedeli"].map((label) => ({
  value: label,
  label,
}));

/** What the rentals brought, item by item: the debts written, and what was changed by hand. */
const rentalIncome = (): ReportDefinition => ({
  id: "rental-income",
  group: "rental",
  title: "Kiralama geliri",
  description:
    "Kira, ek kalem, yansıtma ve iptal bedelleri, KDV dahil; elle değişen fiyatların ve uygun olmayan sürücülerin gerekçeleri. Sonradan değişen tutarın farkı değiştiği güne yazılır. Geçiş ve cezada yalnız hizmet bedeli gelirdir.",
  keywords: "gelir ciro kanal sınıf ek kalem gerekçe",
  source: INCOME.join(" UNION ALL "),
  rowKey: "id",
  columns: [
    { key: "day", label: "Tarih", kind: "date", sort: true },
    { key: "code", label: "Belge", kind: "code", sort: true },
    { key: "customer", label: "Müşteri", kind: "text" },
    { key: "class_name", label: "Sınıf", kind: "text" },
    { key: "channel", label: "Nereden geldi", kind: "text" },
    { key: "item", label: "Kalem", kind: "text" },
    { key: "amount", label: "Tutar", kind: "money", total: "sum", sort: true },
    { key: "price_reason", label: "Fiyat gerekçesi", kind: "text" },
    { key: "driver_reason", label: "Sürücü gerekçesi", kind: "text" },
  ],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "day",
      default: "month",
    },
    {
      key: "item",
      label: "Kalem",
      type: "choice",
      column: "item",
      options: ITEMS,
    },
    {
      key: "has_reason",
      label: "Gerekçeli",
      type: "boolean",
      column: "has_reason",
    },
  ],
  groupings: [
    { key: "item", label: "Kaleme göre", columns: ["item"] },
    { key: "class", label: "Sınıfa göre", columns: ["class_name"] },
    { key: "channel", label: "Nereden geldiğine göre", columns: ["channel"] },
  ],
  sort: { key: "day", direction: "desc" },
});

/** The statuses the rows of a charge's state are kept with, so that a report of one reads only those. */
const STATUSES_OF: Readonly<Record<string, readonly string[]>> = {
  late: ["unmatched", "matched"],
  collected: ["charged"],
};
/** The rows of the choice `label` of a filter alone: the label itself is compared outside. */
const ofChoice = (
  column: string,
  options: readonly { readonly value: string; readonly label: string }[],
  label: unknown,
  kept: Readonly<Record<string, readonly string[]>> = {}
): string => {
  const value = options.find((option) => option.label === label)?.value;
  return value === undefined
    ? ""
    : ` AND ${column} IN (${quoted(kept[value] ?? [value])})`;
};

/** What is still owed of each charge: few beside the charges, from the open items on. */
const OPEN_CHARGES = `SELECT m.source_id AS id, SUM(oi.open_amount) AS amount
  FROM party_open_item oi CROSS JOIN party_movement m ON m.id = oi.movement_id
  WHERE oi.open_amount > 0 AND m.source_type = '${TRIP_RECORD_TYPES.chargeback}'
    AND m.side = 'debit' GROUP BY m.source_id`;

/** Every charge with where it stands and what of it is still owed. */
const charges = (today: () => string, db: SqlConnection): ReportDefinition => {
  const openOf = oncePerRequest(() =>
    JSON.stringify(db.prepare(OPEN_CHARGES).all())
  );
  return {
    id: "charges",
    group: "charges",
    title: "Ceza ve geçiş",
    description:
      "Geçişler, cezalar ve iade farkları: eşleşmeyen, yansıtılan, tahsil edilen ve açık tutarlar.",
    keywords: "hgs ogs ceza geçiş yansıtma hasar",
    source: (values: FilterValues) => {
      const { charge_kind: kind, period, state } = values;
      const { from, to } = (period ?? { from: null, to: null }) as Range;
      return {
        // The days asked for, as the index keeps them: not every charge ever is read for a month.
        params: [
          openOf(values),
          from ?? "",
          to === null ? "9" : addDays(to, 1),
        ],
        sql: `SELECT z.*, CASE WHEN z.is_charged THEN z.total - z.open ELSE 0 END AS collected,
        ${words("z.state", CHARGE_STATES)} AS state_label
      FROM (SELECT y.*, CASE
          WHEN y.status IN ('unmatched', 'matched') AND y.due_on < '${today()}' THEN 'late'
          WHEN y.status = 'charged' AND y.open = 0 THEN 'collected' ELSE y.status END AS state
        FROM (SELECT h.id AS id, h.occurred_at AS occurred_at, substr(h.occurred_at, 1, 10) AS day,
            v.plate AS plate, v.plate_sort AS plate_sort, ${words("h.kind", CHARGE_KINDS)} AS charge_kind,
            h.document_no AS document_no, ${ofContract("k.code")} AS code,
            ${ofContract(accountName("k.account_id"))} AS customer,
            h.amount AS amount, h.fee_amount AS fee, h.amount + h.fee_amount AS total,
            h.status AS status, h.due_on AS due_on, h.status IN ('charged', 'disputed') AS is_charged,
            -- Only a charge that was written to an account can have a debt open there.
            CASE WHEN h.charged_on IS NULL THEN 0 ELSE COALESCE(w.amount, 0) END AS open
          -- The vehicles that have any are read once, not for each charge: LIMIT -1 keeps SQLite from
          -- joining their cards into the charges. A year has hundreds of thousands of them.
          FROM trip_chargeback h JOIN (SELECT t.id AS id, ${plateSql("o.code")} AS plate,
              o.code_key AS plate_sort FROM trip_vehicle t ${CARD}
              WHERE EXISTS (SELECT 1 FROM trip_chargeback c
                WHERE c.vehicle_id = t.id AND c.deleted_at IS NULL) LIMIT -1) v ON v.id = h.vehicle_id
          -- The CAST gives the ids the type of the charges' own, so that SQLite can build an index
          -- over them; the lists of one beside them only say that they are many, so that it does.
          LEFT JOIN (SELECT CAST(json_extract(o.value, '$.id') AS TEXT) AS id,
                json_extract(o.value, '$.amount') AS amount
              FROM json_each(?) o CROSS JOIN json_each('[0]') CROSS JOIN json_each('[0]') LIMIT -1) w ON w.id = h.id
          WHERE h.deleted_at IS NULL AND h.occurred_at >= ? AND h.occurred_at < ?
            ${ofChoice("+h.status", CHARGE_STATES, state, STATUSES_OF)}
            ${ofChoice("h.kind", CHARGE_KINDS, kind)}) y) z`,
      };
    },
    rowKey: "id",
    columns: [
      { key: "day", label: "Tarih", kind: "date", sort: "occurred_at" },
      { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
      { key: "charge_kind", label: "Tür", kind: "text" },
      { key: "document_no", label: "Belge no", kind: "code" },
      { key: "code", label: "Sözleşme", kind: "code" },
      { key: "customer", label: "Müşteri", kind: "text" },
      { key: "state_label", label: "Durum", kind: "text" },
      {
        key: "amount",
        label: "Tutar",
        kind: "money",
        total: "sum",
        sort: true,
      },
      { key: "fee", label: "Hizmet bedeli", kind: "money", total: "sum" },
      { key: "total", label: "Toplam", kind: "money", total: "sum" },
      { key: "collected", label: "Tahsil edilen", kind: "money", total: "sum" },
      { key: "open", label: "Açık", kind: "money", total: "sum" },
    ],
    filters: [
      {
        key: "period",
        label: "Tarih",
        type: "dateRange",
        default: "month",
      },
      {
        key: "state",
        label: "Durum",
        type: "choice",
        column: "state_label",
        options: choices(CHARGE_STATES),
      },
      {
        key: "charge_kind",
        label: "Tür",
        type: "choice",
        column: "charge_kind",
        options: choices(CHARGE_KINDS),
      },
    ],
    groupings: [
      { key: "state", label: "Duruma göre", columns: ["state_label"] },
      { key: "kind", label: "Türe göre", columns: ["charge_kind"] },
      { key: "vehicle", label: "Araca göre", columns: ["plate"] },
    ],
    sort: { key: "day", direction: "desc" },
  };
};

/** Every deposit: what is held, what was cut, and the day a card's hold ends. */
const deposits = (
  today: () => string,
  stateOf: (today: string) => string
): ReportDefinition => ({
  id: "deposits",
  group: "billing",
  title: "Teminat durumu",
  description:
    "Tutulan, kesilen ve geri verilen teminatlar; provizyonların bitiş günü.",
  keywords: "depozito teminat provizyon",
  source: () => ({
    sql: `SELECT t.id AS id, t.taken_on AS taken_on, ${accountName("t.account_id")} AS customer,
        COALESCE((SELECT k.code FROM trip_rental_contract k WHERE k.id = t.source_id),
          (SELECT b.code FROM trip_reservation b WHERE b.id = t.source_id)) AS code,
        ${words("t.kind", DEPOSIT_KIND_OPTIONS)} AS deposit_kind, ${words(`(${stateOf(today())})`, DEPOSIT_STATES)} AS state,
        t.amount AS amount, t.captured AS captured,
        CASE WHEN t.status IN ('held', 'partly_captured') THEN t.amount - t.captured ELSE 0 END AS held,
        CASE WHEN t.status IN ('held', 'partly_captured') THEN 0 ELSE t.amount - t.captured END AS released,
        t.hold_expires_on AS hold_expires_on,
        t.status IN ('held', 'partly_captured') AS is_held
      FROM trip_deposit t WHERE t.deleted_at IS NULL`,
  }),
  rowKey: "id",
  columns: [
    { key: "taken_on", label: "Alındığı gün", kind: "date", sort: true },
    { key: "customer", label: "Müşteri", kind: "text" },
    { key: "code", label: "Belge", kind: "code" },
    { key: "deposit_kind", label: "Şekli", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "amount", label: "Alınan", kind: "money", total: "sum" },
    { key: "captured", label: "Kesilen", kind: "money", total: "sum" },
    { key: "released", label: "Geri verilen", kind: "money", total: "sum" },
    { key: "held", label: "Tutulan", kind: "money", total: "sum", sort: true },
    {
      key: "hold_expires_on",
      label: "Provizyon bitişi",
      kind: "date",
      sort: true,
    },
  ],
  filters: [
    {
      key: "is_held",
      label: "Hâlâ tutulan",
      type: "boolean",
      column: "is_held",
      default: true,
    },
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: choices(DEPOSIT_STATES),
    },
    {
      key: "period",
      label: "Alındığı gün",
      type: "dateRange",
      column: "taken_on",
    },
  ],
  sort: { key: "taken_on", direction: "desc" },
});

export { charges, deposits, occupancy, rentalIncome };
