import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import { quoted } from "./report-parts";

/** A debt that counts: neither taken back nor what takes one back. */
const LIVE_DEBT =
  "m.side = 'debit' AND m.reversal_of IS NULL AND m.reversed_by IS NULL AND m.deleted_at IS NULL";

/**
 * What the contracts were charged for the rent and the extras: a short one's whole debt, a long
 * one's months, each with the days it is of.
 */
const RENT_DEBTS = `SELECT m.id AS id, m.source_id AS contract_id, m.date AS day, m.amount AS amount,
    '2000-01-01T00:00' AS from_at, '2999-01-01T00:00' AS to_at
  FROM party_movement m
  WHERE m.source_type = '${TRIP_RECORD_TYPES.contract}' AND ${LIVE_DEBT}
  UNION ALL
  SELECT b.id, k.id, b.date, b.amount, b.period_start || 'T00:00',
    date(b.period_end, '+1 day') || 'T00:00'
  FROM trip_rental_contract k JOIN billingschedule_accrual b ON b.schedule_id = k.billing_schedule_id
  WHERE b.reversal_of IS NULL AND b.reversed_by IS NULL AND b.deleted_at IS NULL`;

/** The minutes between two wall times, none when the second is not after the first. */
const minutesSql = (from: string, to: string): string =>
  `MAX(0, CAST(ROUND((julianday(${to}) - julianday(${from})) * 1440) AS INTEGER))`;

/**
 * The same by vehicle: a contract whose vehicle was swapped is shared by the minutes each was
 * with the renter, to the kuruş; one no vehicle was out in is the first one's.
 */
const RENT_SHARES = `SELECT id || ':' || line_id AS id, vehicle_id, day,
    CASE WHEN whole > 0 THEN CAST(ROUND(amount * 1.0 * upto / whole) AS INTEGER)
        - CAST(ROUND(amount * 1.0 * (upto - part) / whole) AS INTEGER)
      WHEN place = 1 THEN amount ELSE 0 END AS amount
  FROM (SELECT d.*, SUM(d.part) OVER (PARTITION BY d.id ORDER BY d.starts_at, d.line_id) AS upto,
      SUM(d.part) OVER (PARTITION BY d.id) AS whole,
      ROW_NUMBER() OVER (PARTITION BY d.id ORDER BY d.starts_at, d.line_id) AS place
    FROM (SELECT r.id AS id, r.day AS day, r.amount AS amount, l.id AS line_id,
        l.vehicle_id AS vehicle_id, l.starts_at AS starts_at,
        ${minutesSql("MAX(l.starts_at, r.from_at)", "MIN(COALESCE(l.returned_at, l.ends_at), r.to_at)")} AS part
      FROM (${RENT_DEBTS}) r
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
const CHARGED = "h.status IN ('charged', 'disputed') AND h.deleted_at IS NULL";

/**
 * What each vehicle brought and cost, entry by entry, without VAT: `object_id, day, item, income,
 * expense`. A sold one's price and purchase are those its sale's profit is counted from.
 */
const VEHICLE_MONEY = `SELECT s.id AS id, v.object_id AS object_id, s.day AS day, 'Kira' AS item,
    ${withoutVat("s.amount")} AS income, 0 AS expense
  FROM (${RENT_SHARES}) s JOIN trip_vehicle v ON v.id = s.vehicle_id
  UNION ALL
  SELECT h.id, v.object_id, substr(h.occurred_at, 1, 10), 'Yansıtma', ${CHARGE_WITHOUT_VAT}, 0
  FROM trip_chargeback h JOIN trip_vehicle v ON v.id = h.vehicle_id WHERE ${CHARGED}
  UNION ALL
  SELECT d.id || ':price', t.object_id, d.delivered_on, 'Satış', d.price, 0
  FROM trip_deal d JOIN trip_stock_vehicle t ON t.id = d.stock_vehicle_id
  WHERE d.stage = 'delivered' AND d.deleted_at IS NULL
  UNION ALL
  SELECT d.id || ':cost', t.object_id, d.delivered_on, 'Alış', 0,
    COALESCE(t.purchase_price, t.consignor_price)
  FROM trip_deal d JOIN trip_stock_vehicle t ON t.id = d.stock_vehicle_id
  WHERE d.stage = 'delivered' AND d.deleted_at IS NULL
  UNION ALL
  SELECT e.id, e.object_id, e.spent_on, 'Masraf', 0, e.amount
  FROM trip_vehicle_expense e
  WHERE e.deleted_at IS NULL AND e.reverses_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM trip_vehicle_expense r WHERE r.reverses_id = e.id AND r.deleted_at IS NULL)`;

export {
  CHARGE_INCOME,
  CHARGED,
  LIVE_DEBT,
  minutesSql,
  RENT_DEBTS,
  VEHICLE_MONEY,
};
