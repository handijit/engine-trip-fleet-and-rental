import { debtorsReport } from "@handijitcom/domain-party";
import { cashDayReport } from "@handijitcom/domain-treasury";
import {
  EXPENSE_KINDS,
  STOCK_OWNERSHIPS,
  STOCK_STATUSES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import type {
  FilterValues,
  ReportDefinition,
  ReportGroup,
} from "@handijitcom/report";

import type { MaintenanceDue } from "./hooks";
import { depositStateSql } from "./modules/billing";
import { COST, daysSql, EXPENSES } from "./modules/stock";
import { MATCH_COUNT, wantedStateSql } from "./modules/wanted";
import { CARD, choices, TITLE, words } from "./report-parts";
import { sales, wanted } from "./reports-gallery";
import { charges, deposits, occupancy, rentalIncome } from "./reports-rental";
import { plateSql } from "./vehicle-card";
import { VEHICLE_MONEY } from "./vehicle-money";
import type { TripWorld } from "./world";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "rental", label: "Kiralama" },
  { id: "deals", label: "Satış" },
  { id: "stock", label: "Stok" },
  { id: "vehicles", label: "Araçlar" },
  { id: "charges", label: "Ceza ve geçiş" },
  { id: "wanted", label: "Arayış" },
  { id: "billing", label: "Kasa" },
  { id: "party", label: "Müşteriler" },
]);

const PAPERS = [
  { column: "inspection_due_on", label: "Muayene" },
  { column: "traffic_insurance_ends_on", label: "Trafik sigortası" },
  { column: "casco_ends_on", label: "Kasko" },
] as const;

const MAINTENANCE = "Bakım";
/** How far ahead the report looks for a maintenance. */
const MAINTENANCE_DAYS = 365;

/** Every paper of the vehicles in use with the day it ends, and the maintenance they wait for. */
const documents = (
  today: () => string,
  maintenance: (withinDays: number) => readonly MaintenanceDue[]
): ReportDefinition => ({
  id: "vehicle-documents",
  group: "vehicles",
  title: "Evrak ve bakım",
  description:
    "Muayene, trafik sigortası ve kasko bitiş günleri; vadesi gelen ve bir yıl içinde gelecek bakımlar.",
  keywords: "muayene sigorta kasko evrak belge bakım vade",
  source: () => ({
    sql: `SELECT x.*, CAST(julianday(x.ends_on) - julianday('${today()}') AS INTEGER) AS days_left FROM (
      ${PAPERS.map(
        ({ column, label }) => `SELECT t.id || ':${column}' AS id,
        ${plateSql("o.code")} AS plate, o.code_key AS plate_sort, ${TITLE} AS title,
        '${label}' AS document, '' AS name, p.${column} AS ends_on, NULL AS next_km
      FROM trip_vehicle t ${CARD}
      WHERE t.deleted_at IS NULL AND t.status <> 'sold' AND p.${column} IS NOT NULL`
      ).join(" UNION ALL ")}
      UNION ALL SELECT json_extract(m.value, '$.id'), json_extract(m.value, '$.plate'),
        replace(json_extract(m.value, '$.plate'), ' ', ''), json_extract(m.value, '$.title'),
        '${MAINTENANCE}', json_extract(m.value, '$.name'), json_extract(m.value, '$.dueOn'),
        json_extract(m.value, '$.nextKm')
      FROM json_each(?) m) x`,
    params: [JSON.stringify(maintenance(MAINTENANCE_DAYS))],
  }),
  rowKey: "id",
  columns: [
    { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
    { key: "title", label: "Araç", kind: "text" },
    { key: "document", label: "Belge ya da bakım", kind: "text" },
    { key: "name", label: "Bakımın adı", kind: "text" },
    { key: "ends_on", label: "Bitiş ya da vade", kind: "date", sort: true },
    { key: "days_left", label: "Kalan gün", kind: "integer" },
    { key: "next_km", label: "Bakım km'si", kind: "integer" },
  ],
  filters: [
    {
      key: "document",
      label: "Tür",
      type: "choice",
      column: "document",
      options: [...PAPERS, { label: MAINTENANCE }].map(({ label }) => ({
        value: label,
        label,
      })),
    },
    {
      key: "until",
      label: "Şu güne kadar",
      type: "date",
      column: "ends_on",
      op: "<=",
    },
  ],
  sort: { key: "ends_on", direction: "asc" },
});

type Period = { readonly from: string | null; readonly to: string | null };

/**
 * What each vehicle brought, cost and left, month by month. The entries are hundreds of thousands
 * and the report reads its source more than once (rows, groups, totals): they are added up in one
 * reading per request, whose values the plan hands to every one of its reads.
 */
const profitability = (db: SqlConnection): ReportDefinition => {
  const read = new WeakMap<FilterValues, string>();
  const monthsOf = (values: FilterValues): string => {
    const known = read.get(values);
    if (known !== undefined) return known;
    const { from, to } = (values["period"] ?? {
      from: null,
      to: null,
    }) as Period;
    const rows = JSON.stringify(
      db
        .prepare(
          `SELECT object_id AS object, substr(day, 1, 7) AS month, item, SUM(income) AS income, SUM(expense) AS expense
           FROM (${VEHICLE_MONEY}) WHERE day >= ? AND day <= ? GROUP BY object_id, substr(day, 1, 7), item`
        )
        .all(from ?? "", to ?? "9")
    );
    read.set(values, rows);
    return rows;
  };
  return {
    id: "vehicle-profit",
    group: "vehicles",
    title: "Araç kârlılığı",
    description:
      "Araç başına gelir, masraf ve net, KDV hariç. Kirada geçiş ve cezanın yalnız hizmet bedeli gelirdir; satışta araç bedeli ve alış fiyatı sayılır.",
    keywords: "kâr gelir masraf net araç ay",
    source: (values) => ({
      sql: `SELECT x.object || ':' || x.month || ':' || x.item AS id, x.month AS month_sort,
          substr(x.month, 6, 2) || '.' || substr(x.month, 1, 4) AS month, x.item AS item, x.income AS income,
          x.expense AS expense, x.income - x.expense AS net, ${plateSql("o.code")} AS plate,
          o.code_key AS plate_sort, ${TITLE} AS title
        FROM (SELECT json_extract(value, '$.object') AS object, json_extract(value, '$.month') AS month,
            json_extract(value, '$.item') AS item, json_extract(value, '$.income') AS income,
            json_extract(value, '$.expense') AS expense FROM json_each(?)) x
        JOIN asset_object o ON o.id = x.object
        JOIN vehicle_profile p ON p.object_id = x.object AND p.deleted_at IS NULL`,
      params: [monthsOf(values)],
    }),
    rowKey: "id",
    columns: [
      { key: "month", label: "Ay", kind: "text", sort: "month_sort" },
      { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
      { key: "title", label: "Araç", kind: "text" },
      { key: "item", label: "Kalem", kind: "text" },
      {
        key: "income",
        label: "Gelir",
        kind: "money",
        total: "sum",
        sort: true,
      },
      {
        key: "expense",
        label: "Masraf",
        kind: "money",
        total: "sum",
        sort: true,
      },
      { key: "net", label: "Net", kind: "money", total: "sum", sort: true },
    ],
    filters: [
      { key: "period", label: "Tarih", type: "dateRange", default: "year" },
    ],
    groupings: [
      { key: "vehicle", label: "Araca göre", columns: ["plate", "title"] },
      { key: "month", label: "Aya göre", columns: ["month"] },
      { key: "item", label: "Kaleme göre", columns: ["item"] },
    ],
    defaultGrouping: "vehicle",
    sort: { key: "net", direction: "desc" },
  };
};

/** What the vehicles cost, expense by expense; one taken back is not among them. */
const expenses = (): ReportDefinition => ({
  id: "vehicle-expenses",
  group: "vehicles",
  title: "Araç masrafları",
  description: "Bakım, onarım, sigorta ve öteki masraflar, araca ve türe göre.",
  keywords: "masraf bakım onarım lastik gider",
  source: `SELECT t.id AS id, t.spent_on AS spent_on, ${plateSql("o.code")} AS plate, o.code_key AS plate_sort,
      ${TITLE} AS title, ${words("t.kind", EXPENSE_KINDS)} AS expense_kind, t.note AS note,
      t.amount AS amount, t.vat_amount AS vat, t.amount + t.vat_amount AS total
    FROM trip_vehicle_expense t ${CARD}
    WHERE t.deleted_at IS NULL AND t.reverses_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM trip_vehicle_expense r WHERE r.reverses_id = t.id AND r.deleted_at IS NULL)`,
  rowKey: "id",
  columns: [
    { key: "spent_on", label: "Tarih", kind: "date", sort: true },
    { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
    { key: "title", label: "Araç", kind: "text" },
    { key: "expense_kind", label: "Tür", kind: "text" },
    { key: "note", label: "Not", kind: "text" },
    { key: "amount", label: "Tutar", kind: "money", total: "sum", sort: true },
    { key: "vat", label: "KDV", kind: "money", total: "sum" },
    { key: "total", label: "Toplam", kind: "money", total: "sum", sort: true },
  ],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "spent_on",
      default: "year",
    },
    {
      key: "expense_kind",
      label: "Tür",
      type: "choice",
      column: "expense_kind",
      options: choices(EXPENSE_KINDS),
    },
  ],
  groupings: [
    { key: "vehicle", label: "Araca göre", columns: ["plate", "title"] },
    { key: "kind", label: "Türe göre", columns: ["expense_kind"] },
  ],
  sort: { key: "spent_on", direction: "desc" },
});

/** The stock with the money in it, what each vehicle costs, its days and what is left at the list price. */
const stock = (
  today: () => string,
  agingDays: () => number
): ReportDefinition => ({
  id: "stock",
  group: "stock",
  title: "Stok",
  description:
    "Araçların stok günü, bağlı sermaye, maliyet ve liste fiyatına göre kâr; stok günü eşiğini aşanlar.",
  keywords: "stok maliyet stok günü kâr sermaye",
  source: () => ({
    sql: `SELECT s.*, s.list_price - s.cost AS profit,
        s.is_active AND s.stock_days > ${String(agingDays())} AS is_aging FROM (
      SELECT t.id AS id, ${plateSql("o.code")} AS plate, o.code_key AS plate_sort, ${TITLE} AS title,
        p.model_year AS model_year, ${words("t.ownership", STOCK_OWNERSHIPS)} AS ownership,
        ${words("t.status", STOCK_STATUSES)} AS status, t.acquired_on AS acquired_on,
        ${daysSql(today())} AS stock_days,
        COALESCE(t.purchase_price, t.consignor_price) AS bought, ${EXPENSES} AS expenses,
        ${COST} AS cost, t.list_price AS list_price,
        t.status IN ('in_stock', 'reserved') AS is_active,
        CASE WHEN t.ownership = 'consignment' THEN ${EXPENSES} ELSE ${COST} END AS capital
      FROM trip_stock_vehicle t ${CARD} WHERE t.deleted_at IS NULL) s`,
  }),
  rowKey: "id",
  columns: [
    { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
    { key: "title", label: "Araç", kind: "text" },
    { key: "status", label: "Durum", kind: "text" },
    { key: "ownership", label: "Sahiplik", kind: "text" },
    { key: "acquired_on", label: "Alış günü", kind: "date", sort: true },
    { key: "stock_days", label: "Stok günü", kind: "integer", sort: true },
    { key: "bought", label: "Alış", kind: "money", total: "sum" },
    { key: "expenses", label: "Masraf", kind: "money", total: "sum" },
    { key: "cost", label: "Maliyet", kind: "money", total: "sum", sort: true },
    { key: "capital", label: "Bağlı sermaye", kind: "money", total: "sum" },
    { key: "list_price", label: "Liste fiyatı", kind: "money", total: "sum" },
    {
      key: "profit",
      label: "Beklenen kâr",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  filters: [
    {
      key: "status",
      label: "Durum",
      type: "choice",
      column: "status",
      options: choices(STOCK_STATUSES),
      default: "Satışta",
    },
    {
      key: "ownership",
      label: "Sahiplik",
      type: "choice",
      column: "ownership",
      options: choices(STOCK_OWNERSHIPS),
    },
    {
      key: "is_aging",
      label: "Stok günü eşiğini aşan",
      type: "boolean",
      column: "is_aging",
    },
  ],
  sort: { key: "stock_days", direction: "desc" },
});

/** The engine's reports (Raporlar): the screen, printout and Excel of each come from it. */
const tripReports = ({
  clock: { today },
  data,
  hooks,
  program: { isModuleOn, term },
  setting,
}: Pick<
  TripWorld,
  "clock" | "data" | "hooks" | "program" | "setting"
>): readonly ReportDefinition[] => [
  occupancy(today),
  rentalIncome(),
  sales(),
  stock(today, () => setting("stock.agingDays")),
  profitability(data.db),
  documents(today, (days) => hooks.maintenance.flatMap((due) => due(days))),
  expenses(),
  charges(today),
  wanted({ state: () => wantedStateSql(today()), matches: MATCH_COUNT }),
  cashDayReport({
    id: "cash-day",
    group: "billing",
    partyLabel: term("customer"),
  }),
  // A deposit is taken for a rental; a gallery holds a sale's down payment on the account.
  ...(isModuleOn("rental") ? [deposits(today, depositStateSql)] : []),
  debtorsReport({
    id: "debtors",
    group: "party",
    partyLabel: term("customer"),
  }),
];

export { REPORT_GROUPS, tripReports };
