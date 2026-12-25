import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import { quoted } from "./report-parts";

/** A debt that counts: neither taken back nor what takes one back. */
const LIVE_DEBT =
  "m.side = 'debit' AND m.reversal_of IS NULL AND m.reversed_by IS NULL AND m.deleted_at IS NULL";

/**
 * What the contracts were charged for the rent and the extras: a short one's whole debt, a long
 * one's months, each with the days it is of. `contracts`: a query of the ids asked for, all without.
 */
const rentDebts = (contracts?: string): string => {
  const among = (column: string): string =>
    contracts === undefined ? "" : ` AND ${column} IN (${contracts})`;
  return `SELECT m.id AS id, m.source_id AS contract_id, m.date AS day, m.amount AS amount,
    '2000-01-01T00:00' AS from_at, '2999-01-01T00:00' AS to_at
  FROM party_movement m
  WHERE m.source_type = '${TRIP_RECORD_TYPES.contract}' AND ${LIVE_DEBT}${among("m.source_id")}
  UNION ALL
  SELECT b.id, k.id, b.date, b.amount, b.period_start || 'T00:00',
    date(b.period_end, '+1 day') || 'T00:00'
  FROM trip_rental_contract k JOIN billingschedule_accrual b ON b.schedule_id = k.billing_schedule_id
  WHERE b.reversal_of IS NULL AND b.reversed_by IS NULL AND b.deleted_at IS NULL${among("k.id")}`;
};
const RENT_DEBTS = rentDebts();

/** The minutes between two wall times, none when the second is not after the first. */
const minutesSql = (from: string, to: string): string =>
  `MAX(0, CAST(ROUND((julianday(${to}) - julianday(${from})) * 1440) AS INTEGER))`;

/** The contracts whose vehicle was swapped: few, and only they are shared out. */
const SWAPPED =
  "SELECT contract_id FROM trip_rental_line WHERE swapped_from_id IS NOT NULL";
/** The contracts a vehicle was in. Binds the vehicle. */
const OF_VEHICLE =
  "SELECT contract_id FROM trip_rental_line WHERE vehicle_id = ? AND deleted_at IS NULL";

/**
 * The same by vehicle: a contract whose vehicle was swapped is shared by the minutes each was
 * with the renter, to the kuruş; one no vehicle was out in is the first one's. A debt has one day:
 * it stands in the partitions so that a period asked for outside reaches the debts themselves.
 */
const rentShares = (
  contracts?: string
): string => `SELECT r.id || ':' || l.id AS id,
    l.vehicle_id AS vehicle_id, r.day AS day, r.amount AS amount
  FROM (${rentDebts(contracts)}) r
  JOIN trip_rental_line l ON l.contract_id = r.contract_id AND l.deleted_at IS NULL
  WHERE r.contract_id NOT IN (${SWAPPED})
  UNION ALL
  SELECT id || ':' || line_id, vehicle_id, day,
    CASE WHEN whole > 0 THEN CAST(ROUND(amount * 1.0 * upto / whole) AS INTEGER)
        - CAST(ROUND(amount * 1.0 * (upto - part) / whole) AS INTEGER)
      WHEN place = 1 THEN amount ELSE 0 END
  FROM (SELECT d.*, SUM(d.part) OVER (PARTITION BY d.id, d.day ORDER BY d.starts_at, d.line_id) AS upto,
      SUM(d.part) OVER (PARTITION BY d.id, d.day) AS whole,
      ROW_NUMBER() OVER (PARTITION BY d.id, d.day ORDER BY d.starts_at, d.line_id) AS place
    FROM (SELECT r.id AS id, r.day AS day, r.amount AS amount, l.id AS line_id,
        l.vehicle_id AS vehicle_id, l.starts_at AS starts_at,
        ${minutesSql("MAX(l.starts_at, r.from_at)", "MIN(COALESCE(l.returned_at, l.ends_at), r.to_at)")} AS part
      FROM (${rentDebts(contracts === undefined ? SWAPPED : `${SWAPPED} INTERSECT ${contracts}`)}) r
      JOIN trip_rental_line l ON l.contract_id = r.contract_id AND l.deleted_at IS NULL) d)`;

/** An amount with the general rate inside it, without it. */
const withoutVat = (amount: string): string =>
  `CAST(ROUND((${amount}) * 100.0 / 120) AS INTEGER)`;

/** What is only passed on to the renter: the fee over it is the company's, not the toll or fine. */
const PASSED_ON = quoted(["toll", "toll_violation", "traffic_fine"]);
/** What a charge brings with its VAT; a penalty and a compensation have none. */
const CHARGE_INCOME = `CASE WHEN h.kind IN (${PASSED_ON}) THEN h.fee_amount ELSE h.amount + h.fee_amount END`;
const CHARGE_WITHOUT_VAT = `CASE
  WHEN h.kind IN (${quoted(["toll_violation", "traffic_fine", "damage", "value_loss"])}) THEN ${CHARGE_INCOME}
  ELSE ${withoutVat(CHARGE_INCOME)} END`;
/**
 * The charges written to a renter's account, `h`, with the debt that says it, `m`: they are of the
 * day they were asked for, not of the road's.
 */
const chargeDebts = (tables: string): string => `${tables} ON h.id = m.source_id
  AND h.status IN ('charged', 'disputed') AND h.deleted_at IS NULL`;
const CHARGE_DEBTS = chargeDebts("party_movement m JOIN trip_chargeback h");
/** The same read from the charges on, a cross join keeping the order: for one vehicle's few. */
const VEHICLE_CHARGE_DEBTS = chargeDebts(
  "trip_chargeback h CROSS JOIN party_movement m"
);
const IS_CHARGE_DEBT = `m.source_type = '${TRIP_RECORD_TYPES.chargeback}' AND ${LIVE_DEBT}`;

const DEAL_OF_STOCK = `trip_deal d JOIN trip_stock_vehicle t ON t.id = d.stock_vehicle_id
  WHERE d.stage = 'delivered' AND d.deleted_at IS NULL`;
/**
 * What each vehicle brought and cost, entry by entry, without VAT: `object_id, day, item, income,
 * expense`, a query a kind. A sold one's price and purchase are those its sale's profit is counted
 * from. For one vehicle only its own contracts and charges are read.
 */
const moneyArms = (isOne: boolean): readonly string[] => [
  `SELECT s.id AS id, v.object_id AS object_id, s.day AS day, 'Kira' AS item,
    ${withoutVat("s.amount")} AS income, 0 AS expense
  FROM (${rentShares(isOne ? OF_VEHICLE : undefined)}) s JOIN trip_vehicle v ON v.id = s.vehicle_id`,
  `SELECT h.id AS id, v.object_id AS object_id, m.date AS day,
    'Yansıtma' AS item, ${CHARGE_WITHOUT_VAT} AS income, 0 AS expense
  FROM ${isOne ? VEHICLE_CHARGE_DEBTS : CHARGE_DEBTS} JOIN trip_vehicle v ON v.id = h.vehicle_id
  WHERE ${isOne ? "h.vehicle_id = ? AND " : ""}${IS_CHARGE_DEBT}`,
  `SELECT d.id || ':price' AS id, t.object_id AS object_id, d.delivered_on AS day, 'Satış' AS item,
    d.price AS income, 0 AS expense
  FROM ${DEAL_OF_STOCK}`,
  `SELECT d.id || ':cost' AS id, t.object_id AS object_id, d.delivered_on AS day, 'Alış' AS item,
    0 AS income, COALESCE(t.purchase_price, t.consignor_price) AS expense
  FROM ${DEAL_OF_STOCK}`,
  `SELECT e.id AS id, e.object_id AS object_id, e.spent_on AS day, 'Masraf' AS item, 0 AS income,
    e.amount AS expense
  FROM trip_vehicle_expense e
  WHERE e.deleted_at IS NULL AND e.reverses_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM trip_vehicle_expense r WHERE r.reverses_id = e.id AND r.deleted_at IS NULL)`,
];

/** One vehicle's money: binds its id `ONE_VEHICLE_BINDS` times. */
const ONE_VEHICLE_MONEY = moneyArms(true).join(" UNION ALL ");
const ONE_VEHICLE_BINDS = ONE_VEHICLE_MONEY.split("?").length - 1;

/**
 * Every vehicle's money added up by month and kind, over the first and last day bound for each of
 * the `MONEY_KINDS`. Each kind is added up on its own, which sorts far less than all together.
 */
const MONTHLY_MONEY = moneyArms(false)
  .map(
    (arm) => `SELECT object_id AS object, substr(day, 1, 7) AS month, item,
      SUM(income) AS income, SUM(expense) AS expense
    FROM (${arm}) WHERE day >= ? AND day <= ? GROUP BY object_id, substr(day, 1, 7), item`
  )
  .join(" UNION ALL ");
const MONEY_KINDS = moneyArms(false).length;

export {
  CHARGE_DEBTS,
  CHARGE_INCOME,
  IS_CHARGE_DEBT,
  LIVE_DEBT,
  minutesSql,
  MONEY_KINDS,
  MONTHLY_MONEY,
  ONE_VEHICLE_BINDS,
  ONE_VEHICLE_MONEY,
  RENT_DEBTS,
};
