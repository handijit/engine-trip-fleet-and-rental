import {
  STOCK_OWNERSHIPS,
  WANTED_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReportDefinition } from "@handijitcom/report";

import { accountName } from "./account";
import { COST } from "./modules/stock";
import { CARD, choices, TITLE, words } from "./report-parts";
import { plateSql } from "./vehicle-card";

/** What each delivered sale left: to the partners and to the gallery. */
const sales = (): ReportDefinition => ({
  id: "sales",
  group: "deals",
  title: "Satış ve kâr",
  description:
    "Teslim edilen satışların maliyeti, kârı ve ortak payları; en düşük fiyatın altında satılanların gerekçesi.",
  keywords: "satış kâr ortak payı danışman komisyon",
  source: `SELECT y.*, y.price - y.cost AS profit, y.price - y.cost - y.partners AS ours,
      y.reason <> '' AS is_below
    FROM (SELECT d.id AS id, d.delivered_on AS delivered_on, d.code AS code, ${plateSql("o.code")} AS plate,
        o.code_key AS plate_sort, ${TITLE} AS title, ${words("t.ownership", STOCK_OWNERSHIPS)} AS ownership,
        ${accountName("d.buyer_account_id")} AS buyer,
        COALESCE((SELECT e.name FROM employee_staff e WHERE e.id = d.salesperson_id), '') AS salesperson,
        d.price AS price, ${COST} AS cost,
        COALESCE((SELECT SUM(s.amount) FROM trip_deal_distribution s WHERE s.deal_id = d.id
          AND s.role = 'partner' AND s.deleted_at IS NULL AND s.reverses_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM trip_deal_distribution r WHERE r.reverses_id = s.id AND r.deleted_at IS NULL)), 0) AS partners,
        t.min_price AS min_price, d.below_min_reason AS reason
      FROM trip_deal d JOIN trip_stock_vehicle t ON t.id = d.stock_vehicle_id ${CARD}
      WHERE d.stage = 'delivered' AND d.deleted_at IS NULL) y`,
  rowKey: "id",
  columns: [
    { key: "delivered_on", label: "Teslim", kind: "date", sort: true },
    { key: "code", label: "Satış", kind: "code" },
    { key: "plate", label: "Plaka", kind: "code", sort: "plate_sort" },
    { key: "title", label: "Araç", kind: "text" },
    { key: "ownership", label: "Sahiplik", kind: "text" },
    { key: "buyer", label: "Alıcı", kind: "text" },
    { key: "salesperson", label: "Danışman", kind: "text" },
    { key: "price", label: "Satış", kind: "money", total: "sum", sort: true },
    { key: "cost", label: "Maliyet", kind: "money", total: "sum" },
    { key: "profit", label: "Kâr", kind: "money", total: "sum", sort: true },
    { key: "partners", label: "Ortak payı", kind: "money", total: "sum" },
    { key: "ours", label: "Bize kalan", kind: "money", total: "sum" },
    { key: "min_price", label: "En düşük fiyat", kind: "money", hidden: true },
    { key: "reason", label: "Altında satış gerekçesi", kind: "text" },
  ],
  filters: [
    {
      key: "period",
      label: "Teslim",
      type: "dateRange",
      column: "delivered_on",
      default: "year",
    },
    {
      key: "ownership",
      label: "Sahiplik",
      type: "choice",
      column: "ownership",
      options: choices(STOCK_OWNERSHIPS),
    },
    {
      key: "is_below",
      label: "En düşük fiyatın altında",
      type: "boolean",
      column: "is_below",
    },
  ],
  groupings: [
    { key: "salesperson", label: "Danışmana göre", columns: ["salesperson"] },
    { key: "ownership", label: "Sahipliğe göre", columns: ["ownership"] },
  ],
  sort: { key: "delivered_on", direction: "desc" },
});

/** The wanted vehicles: what waits, what the stock has of it, and who bought in the end. */
const wanted = (sql: {
  readonly state: () => string;
  readonly matches: string;
}): ReportDefinition => ({
  id: "wanted",
  group: "wanted",
  title: "Arayış",
  description:
    "Müşterilerin aradığı araçlar, stokta eşleşenler ve satışa dönenler.",
  keywords: "arayış talep bekleyen müşteri eşleşme dönüşüm",
  source: () => ({
    sql: `SELECT y.*, ${words("y.state_code", WANTED_STATES)} AS state,
        CASE WHEN y.state_code = 'closed' THEN 0 ELSE y.found END AS matches,
        1 AS wanted
      FROM (SELECT t.id AS id, date(t.created_at, '+3 hours') AS asked_on,
          ${accountName("t.account_id")} AS customer, TRIM(t.make || ' ' || t.model) AS sought,
          t.budget_max AS budget, t.expires_on AS expires_on, ${sql.state()} AS state_code,
          ${sql.matches} AS found, t.close_reason AS close_reason,
          EXISTS (SELECT 1 FROM trip_deal d WHERE d.buyer_account_id = t.account_id
            AND d.stage <> 'cancelled' AND d.deleted_at IS NULL AND d.created_at >= t.created_at) AS is_sold
        FROM trip_wanted t WHERE t.deleted_at IS NULL) y`,
  }),
  rowKey: "id",
  columns: [
    { key: "asked_on", label: "Tarih", kind: "date", sort: true },
    { key: "customer", label: "Müşteri", kind: "text" },
    { key: "sought", label: "Aranan", kind: "text" },
    { key: "budget", label: "Bütçe", kind: "money", sort: true },
    { key: "state", label: "Durum", kind: "text" },
    { key: "matches", label: "Eşleşen araç", kind: "integer" },
    { key: "wanted", label: "Arayış", kind: "integer", total: "sum" },
    {
      key: "is_sold",
      label: "Satışa döndü",
      kind: "integer",
      total: "sum",
    },
    { key: "expires_on", label: "Son gün", kind: "date", sort: true },
    { key: "close_reason", label: "Kapanış nedeni", kind: "text" },
  ],
  filters: [
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: choices(WANTED_STATES),
    },
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "asked_on",
      default: "year",
    },
  ],
  groupings: [{ key: "state", label: "Duruma göre", columns: ["state"] }],
  sort: { key: "asked_on", direction: "desc" },
});

export { sales, wanted };
