import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import { quoted } from "./report-parts";

/** A delivery that was taken back on a later day: what the reports said of it, until that day. */
type TakenBack = {
  readonly day: string;
  readonly until: string;
  readonly price: number;
  readonly bought: number;
  readonly cost: number;
  readonly partners: number;
};

/** A debt that counts: neither taken back nor what takes one back. */
const LIVE_DEBT =
  "m.side = 'debit' AND m.reversal_of IS NULL AND m.reversed_by IS NULL AND m.deleted_at IS NULL";

/**
 * The contracts whose debt was changed on another day than its first: few, by an index of their
 * own. The rest is read by the ledger's days, which hold the live debts alone.
 */
const CHANGED =
  "SELECT id FROM trip_rental_contract WHERE json_array_length(rent_json) > 1";

/** The rows `d` of one source and day with the row `of`: what they add up to, and the first one. */
const ofOneDay = (
  from: string,
  isSame: string
): { readonly change: string; readonly first: string } => ({
  // One taken back is taken off on its own day. The CAST gives the sum the type of the arms' own
  // amounts: SQLite joins arms of another type without looking at the days asked for.
  change: `CAST((SELECT SUM(CASE d.side WHEN 'debit' THEN d.amount ELSE -d.amount END) FROM ${from} d WHERE ${isSame}) AS INTEGER)`,
  first: `(SELECT MIN(d.id) FROM ${from} d WHERE ${isSame})`,
});
const isDebt = (m: string): string =>
  `${m}.source_type = '${TRIP_RECORD_TYPES.contract}' AND ${m}.deleted_at IS NULL
      AND (${m}.side = 'debit') = (${m}.reversal_of IS NULL)`;
const DEBT_OF_DAY = ofOneDay(
  "party_movement",
  `d.source_id = m.source_id AND d.date = m.date AND ${isDebt("d")}`
);
const MONTH_OF_DAY = ofOneDay(
  "billingschedule_accrual",
  `d.schedule_id = b.schedule_id AND d.date = b.date AND d.period_start = b.period_start
      AND d.period_end = b.period_end AND d.deleted_at IS NULL`
);

/**
 * What the contracts were charged for the rent and the extras: a short one's debt and each later
 * change of it, on the day it was written; a long one's months, each with the days it is of and
 * with its own changes. `contracts`: a query of the ids asked for, all without. `isByDay`: a period
 * is asked for that is short beside the years, so its days are read; `+` keeps SQLite, which has no
 * statistics here, from reading every rental's debt instead. No arm groups its rows: SQLite would
 * read every year before it looked at the days asked for.
 */
const rentDebtArms = (
  contracts?: string,
  isByDay = false
): readonly string[] => {
  const among = (column: string): string =>
    contracts === undefined ? "" : ` AND ${column} IN (${contracts})`;
  const always = "'2000-01-01T00:00' AS from_at, '2999-01-01T00:00' AS to_at";
  return [
    `SELECT m.id AS id, m.source_id AS contract_id, m.date AS day, m.amount AS amount, ${always}
  FROM party_movement m
  WHERE ${isByDay ? "+" : ""}m.source_type = '${TRIP_RECORD_TYPES.contract}' AND ${LIVE_DEBT}${among("m.source_id")}
    AND m.source_id NOT IN (${CHANGED})`,
    `SELECT m.id AS id, m.source_id AS contract_id, m.date AS day, ${DEBT_OF_DAY.change} AS amount, ${always}
  FROM trip_rental_contract c CROSS JOIN party_movement m ON m.source_id = c.id AND ${isDebt("m")}
  WHERE json_array_length(c.rent_json) > 1${among("c.id")}
    AND m.id = ${DEBT_OF_DAY.first} AND ${DEBT_OF_DAY.change} <> 0`,
    `SELECT b.id AS id, k.id AS contract_id, b.date AS day, ${MONTH_OF_DAY.change} AS amount,
    b.period_start || 'T00:00' AS from_at, date(b.period_end, '+1 day') || 'T00:00' AS to_at
  FROM trip_rental_contract k CROSS JOIN billingschedule_accrual b ON b.schedule_id = k.billing_schedule_id
  WHERE k.billing_schedule_id IS NOT NULL AND b.deleted_at IS NULL${among("k.id")}
    AND b.id = ${MONTH_OF_DAY.first} AND ${MONTH_OF_DAY.change} <> 0`,
  ];
};
const rentDebts = (contracts?: string): string =>
  rentDebtArms(contracts).join(" UNION ALL ");
/** The same of every contract, for a period: a query each, so that each is read by its days. */
const RENT_DEBTS = rentDebtArms(undefined, true);

/**
 * The expenses `e` a period counts: one taken back stays on its day and its reversal goes off on
 * the day it was taken back; the two of one day are not seen.
 */
const countedExpense = (
  e: string
): string => `${e}.deleted_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM trip_vehicle_expense p
    WHERE p.reverses_id = ${e}.id AND p.spent_on = ${e}.spent_on AND p.deleted_at IS NULL)
  AND (${e}.reverses_id IS NULL OR NOT EXISTS (SELECT 1 FROM trip_vehicle_expense p
    WHERE p.id = ${e}.reverses_id AND p.spent_on = ${e}.spent_on))`;

/** The minutes between two wall times, none when the second is not after the first. */
const minutesSql = (from: string, to: string): string =>
  `MAX(0, CAST(ROUND((julianday(${to}) - julianday(${from})) * 1440) AS INTEGER))`;

/** An amount with the general rate inside it, without it. */
const withoutVat = (amount: string): string =>
  `CAST(ROUND((${amount}) * 100.0 / 120) AS INTEGER)`;

/** What a vehicle has more, or less, of a contract's rent since a day; without VAT. */
type RentShare = {
  readonly on: string;
  readonly vehicle: string;
  readonly amount: number;
};
/** The contracts a vehicle was in. Binds the vehicle. */
const OF_VEHICLE =
  "SELECT contract_id FROM trip_rental_line WHERE vehicle_id = ? AND deleted_at IS NULL";
/** The debts of one contract, without VAT. Binds its id `RENT_DEBTS_OF_ONE_BINDS` times. */
const RENT_DEBTS_OF_ONE = `SELECT ${withoutVat("amount")} AS net, from_at AS "from", to_at AS "to"
  FROM (${rentDebts("SELECT ?")}) ORDER BY day, id`;
const RENT_DEBTS_OF_ONE_BINDS = RENT_DEBTS_OF_ONE.split("?").length - 1;

/**
 * The same by vehicle, without VAT: a debt is the contract's first vehicle's on its own day, and
 * what a swap moved from it to another is of the day it was moved (`shareRent`). Those shared are
 * few, by an index of their own. Entries only to be added up, `WITH_RENT` after.
 */
const rentSharesOf = (
  debts: readonly string[],
  contracts?: string
): readonly string[] => [
  ...debts.map(
    (
      arm
    ) => `SELECT r.id AS id, l.vehicle_id AS vehicle_id, r.day AS day, ${withoutVat("r.amount")} AS amount
  FROM (${arm}) r
  JOIN trip_rental_line l ON l.contract_id = r.contract_id AND l.swapped_from_id IS NULL
    AND l.deleted_at IS NULL`
  ),
  `SELECT k.id || ':' || s.key AS id, json_extract(s.value, '$.vehicle') AS vehicle_id,
    json_extract(s.value, '$.on') AS day, json_extract(s.value, '$.amount') AS amount
  FROM trip_rental_contract k JOIN json_each(k.share_json) s
  WHERE k.share_json <> '[]'${contracts === undefined ? "" : ` AND k.id IN (${contracts})`}`,
];
const rentShares = (contracts?: string): string =>
  rentSharesOf([rentDebts(contracts)], contracts).join(" UNION ALL ");
/** Once added up: a rent wholly moved to another vehicle leaves no line of nought. */
const WITH_RENT = "HAVING item <> 'Kira' OR SUM(income) <> 0";

/** What is only passed on to the renter: the fee over it is the company's, not the toll or fine. */
const PASSED_ON = quoted(["toll", "toll_violation", "traffic_fine"]);
/** What a charge brings with its VAT; a penalty and a compensation have none. */
const CHARGE_INCOME = `CASE WHEN h.kind IN (${PASSED_ON}) THEN h.fee_amount ELSE h.amount + h.fee_amount END`;
const CHARGE_WITHOUT_VAT = `CASE
  WHEN h.kind IN (${quoted(["toll_violation", "traffic_fine", "damage", "value_loss"])}) THEN ${CHARGE_INCOME}
  ELSE ${withoutVat(CHARGE_INCOME)} END`;
/** The charges `h` that stand on a renter's account: of the day they were asked for, not the road's. */
const IS_CHARGED = "h.charged_on IS NOT NULL AND h.deleted_at IS NULL";
/** Those given up on a later day than they were asked for: what they brought goes on that day. */
const IS_UNCHARGED = "h.uncharged_on IS NOT NULL AND h.deleted_at IS NULL";

/** The deliveries `b` of the sales `d` taken back on a later day. */
const IS_TAKEN_BACK = "d.taken_back_json <> '[]' AND d.deleted_at IS NULL";
const DELIVERIES = "json_each(d.taken_back_json) b";
const backField = (key: keyof TakenBack): string =>
  `json_extract(b.value, '$.${key}')`;
/** A delivery taken back, entry by entry: on its own day, and off on the day it was taken back. */
const takenBackArms: readonly string[] = (
  [
    ["day", ""],
    ["until", "-"],
  ] as const
).map(
  ([
    day,
    sign,
  ]) => `SELECT d.id || ':${day}:' || b.key || ':' || i.item AS id, t.object_id AS object_id,
    ${backField(day)} AS day, i.item AS item,
    CASE i.item WHEN 'Satış' THEN ${sign}${backField("price")} ELSE 0 END AS income,
    CASE i.item WHEN 'Alış' THEN ${sign}${backField("bought")} ELSE 0 END AS expense
  FROM (SELECT 'Satış' AS item UNION ALL SELECT 'Alış') i, trip_deal d
  CROSS JOIN trip_stock_vehicle t ON t.id = d.stock_vehicle_id JOIN ${DELIVERIES} WHERE ${IS_TAKEN_BACK}`
);

const DEAL_OF_STOCK = `trip_deal d JOIN trip_stock_vehicle t ON t.id = d.stock_vehicle_id
  WHERE d.stage = 'delivered' AND d.deleted_at IS NULL`;
/**
 * What each vehicle of the fleet brought, entry by entry, without VAT: `id, vehicle_id, day, item,
 * income, expense`, a query a kind. For one vehicle only its own contracts and charges are read.
 */
const fleetArms = (isOne: boolean): readonly string[] => [
  `SELECT s.id AS id, s.vehicle_id AS vehicle_id, s.day AS day, 'Kira' AS item,
    s.amount AS income, 0 AS expense
  FROM (${rentShares(isOne ? OF_VEHICLE : undefined)}) s`,
  // Of the whole fleet a vehicle's day is one entry, added up in the order the index keeps them.
  `SELECT ${isOne ? "h.id AS id, " : ""}h.vehicle_id AS vehicle_id, h.charged_on AS day,
    'Yansıtma' AS item, ${isOne ? CHARGE_WITHOUT_VAT : `SUM(${CHARGE_WITHOUT_VAT})`} AS income, 0 AS expense
  FROM trip_chargeback h WHERE ${isOne ? "h.vehicle_id = ? AND " : ""}${IS_CHARGED}
  ${isOne ? "" : "GROUP BY h.charged_on, h.vehicle_id"}`,
  `SELECT h.id || ':off' AS id, h.vehicle_id AS vehicle_id, h.uncharged_on AS day,
    'Yansıtma' AS item, -(${CHARGE_WITHOUT_VAT}) AS income, 0 AS expense
  FROM trip_chargeback h WHERE ${isOne ? "h.vehicle_id = ? AND " : ""}${IS_UNCHARGED}`,
];
/**
 * What the sales and the expenses brought and cost, the same way but by the vehicle's own card:
 * `object_id`. A sold one's price and purchase are those its sale's profit is counted from.
 */
const cardArms: readonly string[] = [
  ...takenBackArms,
  `SELECT d.id || ':price' AS id, t.object_id AS object_id, d.delivered_on AS day, 'Satış' AS item,
    d.price AS income, 0 AS expense
  FROM ${DEAL_OF_STOCK}`,
  `SELECT d.id || ':cost' AS id, t.object_id AS object_id, d.delivered_on AS day, 'Alış' AS item,
    0 AS income, COALESCE(t.purchase_price, t.consignor_price) AS expense
  FROM ${DEAL_OF_STOCK}`,
  `SELECT e.id AS id, e.object_id AS object_id, e.spent_on AS day, 'Masraf' AS item, 0 AS income,
    e.amount AS expense
  FROM trip_vehicle_expense e
  WHERE ${countedExpense("e")}`,
];

/** One vehicle's money: binds its id `ONE_VEHICLE_BINDS` times. */
const ONE_VEHICLE_MONEY = [
  ...fleetArms(true).map(
    (
      arm
    ) => `SELECT a.id AS id, v.object_id AS object_id, a.day AS day, a.item AS item,
      a.income AS income, a.expense AS expense
    FROM (${arm}) a JOIN trip_vehicle v ON v.id = a.vehicle_id`
  ),
  ...cardArms,
].join(" UNION ALL ");
const ONE_VEHICLE_BINDS = ONE_VEHICLE_MONEY.split("?").length - 1;

/** The entries of a kind over a first and last day, added up by `owner`, month and kind. */
const byMonth = (arm: string, owner: string): string =>
  `SELECT ${owner} AS owner, substr(day, 1, 7) AS month, item, SUM(income) AS income, SUM(expense) AS expense
  FROM (${arm}) WHERE day >= ? AND day <= ? GROUP BY ${owner}, substr(day, 1, 7), item`;
/**
 * The rent by month: each source of it is added up on its own, which SQLite does out of its tables
 * without handing every debt of every year from query to query, and then the four together.
 */
const RENT_ARMS = rentSharesOf(rentDebtArms());
const RENT_BY_MONTH = `SELECT v.object_id AS object, g.month AS month, g.item AS item,
    SUM(g.income) AS income, 0 AS expense
  FROM (${RENT_ARMS.map(
    (
      arm
    ) => `SELECT vehicle_id AS owner, substr(day, 1, 7) AS month, 'Kira' AS item, SUM(amount) AS income
    FROM (${arm}) WHERE day >= ? AND day <= ? GROUP BY vehicle_id, substr(day, 1, 7)`
  ).join(" UNION ALL ")}) g JOIN trip_vehicle v ON v.id = g.owner
  GROUP BY v.object_id, g.month ${WITH_RENT}`;
const [, ...CHARGE_ARMS] = fleetArms(false);
/**
 * Every vehicle's money added up by month and kind, over the first and last day bound for each of
 * the `MONEY_KINDS`. Each kind is added up on its own, which sorts far less than all together, and
 * the fleet's before its vehicles' cards are looked up: a year has many entries a vehicle.
 */
const MONTHLY_MONEY = [
  RENT_BY_MONTH,
  ...CHARGE_ARMS.map(
    (arm) => `SELECT v.object_id AS object, g.month AS month, g.item AS item,
      SUM(g.income) AS income, SUM(g.expense) AS expense
    FROM (${byMonth(arm, "vehicle_id")}) g JOIN trip_vehicle v ON v.id = g.owner
    GROUP BY v.object_id, g.month, g.item`
  ),
  ...cardArms.map(
    (arm) => `SELECT owner AS object, month, item, income, expense
    FROM (${byMonth(arm, "object_id")})`
  ),
].join(" UNION ALL ");
const MONEY_KINDS = RENT_ARMS.length + CHARGE_ARMS.length + cardArms.length;

export type { RentShare, TakenBack };
export {
  backField,
  CHARGE_INCOME,
  countedExpense,
  DELIVERIES,
  IS_CHARGED,
  IS_TAKEN_BACK,
  IS_UNCHARGED,
  LIVE_DEBT,
  minutesSql,
  MONEY_KINDS,
  MONTHLY_MONEY,
  ONE_VEHICLE_BINDS,
  ONE_VEHICLE_MONEY,
  RENT_DEBTS,
  RENT_DEBTS_OF_ONE,
  RENT_DEBTS_OF_ONE_BINDS,
  WITH_RENT,
};
