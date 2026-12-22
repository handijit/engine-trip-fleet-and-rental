import { debtorsReport } from "@handijitcom/domain-party";
import {
  EXPENSE_KINDS,
  STOCK_OWNERSHIPS,
  STOCK_STATUSES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

import { plateSql } from "./vehicle-card";
import { COST, daysSql, EXPENSES } from "./modules/stock";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "vehicles", label: "Araçlar" },
  { id: "stock", label: "Stok" },
  { id: "party", label: "Müşteri hesabı" },
]);

type Option = { readonly value: string; readonly label: string };
/** A choice column in the user's words. */
const words = (column: string, options: readonly Option[]): string =>
  `CASE ${column} ${options
    .map(({ value, label }) => `WHEN '${value}' THEN '${label}'`)
    .join(" ")} ELSE '' END`;
const choices = (options: readonly Option[]) =>
  options.map(({ label }) => ({ value: label, label }));

const TITLE = "TRIM(p.make || ' ' || p.model)";
const CARD = `JOIN asset_object o ON o.id = t.object_id
  JOIN vehicle_profile p ON p.object_id = t.object_id AND p.deleted_at IS NULL`;

const PAPERS = [
  { column: "inspection_due_on", label: "Muayene" },
  { column: "traffic_insurance_ends_on", label: "Trafik sigortası" },
  { column: "casco_ends_on", label: "Kasko" },
] as const;

/** Every paper of the vehicles in use with the day it ends. */
const documents = (today: () => string): ReportDefinition => ({
  id: "vehicle-documents",
  group: "vehicles",
  title: "Evrak bitişleri",
  description: "Muayene, trafik sigortası ve kasko bitiş günleri.",
  keywords: "muayene sigorta kasko evrak belge",
  source: () => ({
    sql: PAPERS.map(
      ({
        column,
        label,
      }) => `SELECT t.id || ':${column}' AS id, ${plateSql("o.code")} AS plate,
        o.code_key AS plate_sort, ${TITLE} AS title, '${label}' AS document,
        p.${column} AS ends_on,
        CAST(julianday(p.${column}) - julianday('${today()}') AS INTEGER) AS days_left
      FROM trip_vehicle t ${CARD}
      WHERE t.deleted_at IS NULL AND t.status <> 'sold' AND p.${column} IS NOT NULL`
    ).join(" UNION ALL "),
  }),
  rowKey: "id",
  columns: [
    { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
    { key: "title", label: "Araç", kind: "text" },
    { key: "document", label: "Belge", kind: "text" },
    { key: "ends_on", label: "Bitiş", kind: "date", sort: true },
    { key: "days_left", label: "Kalan gün", kind: "integer" },
  ],
  filters: [
    {
      key: "document",
      label: "Belge",
      type: "choice",
      column: "document",
      options: PAPERS.map(({ label }) => ({ value: label, label })),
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

/** The stock with what each vehicle costs, its days and what is left at the list price. */
const stock = (today: () => string): ReportDefinition => ({
  id: "stock",
  group: "stock",
  title: "Stok",
  description: "Araçların stok günü, maliyeti ve liste fiyatına göre kârı.",
  keywords: "stok maliyet stok günü kâr sermaye",
  source: () => ({
    sql: `SELECT s.*, s.list_price - s.cost AS profit FROM (
      SELECT t.id AS id, ${plateSql("o.code")} AS plate, o.code_key AS plate_sort, ${TITLE} AS title,
        p.model_year AS model_year, ${words("t.ownership", STOCK_OWNERSHIPS)} AS ownership,
        ${words("t.status", STOCK_STATUSES)} AS status, t.acquired_on AS acquired_on,
        ${daysSql(today())} AS stock_days,
        COALESCE(t.purchase_price, t.consignor_price) AS bought, ${EXPENSES} AS expenses,
        ${COST} AS cost, t.list_price AS list_price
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
  ],
  sort: { key: "stock_days", direction: "desc" },
});

/** The engine's reports (Raporlar): the screen, printout and Excel of each come from it. */
const tripReports = (
  term: (key: string) => string,
  today: () => string
): readonly ReportDefinition[] => [
  documents(today),
  expenses(),
  stock(today),
  debtorsReport({
    id: "debtors",
    group: "party",
    partyLabel: term("customer"),
  }),
];

export { REPORT_GROUPS, tripReports };
