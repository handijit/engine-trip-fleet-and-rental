import type { LineInput } from "@handijitcom/domain-commercial-document";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  APPRAISAL,
  DEAL,
  distribute,
  isReportFresh,
  outsideRules,
  FRESH_REPORT,
  REPORT,
  REPORT_DATE,
  specialBase,
  STOCK_VEHICLE,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { DealShare } from "@handijitcom/engine-trip-fleet-and-rental";

import { accountName } from "./account";
import { invoicedOf, invoiceLine } from "./invoicing";
import { FILES, missingFile } from "./modules/stock";
import { money } from "./money";
import type { MoneySource } from "./money-source";
import { downPayments } from "./own-money";
import type { TripWorld } from "./world";

/** The special base's code in GİB's list: a used vehicle bought without VAT. */
const USED_VEHICLE = "812";
/** The rate of a used vehicle, whatever the company's is (KDV Kanunu md. 28; the special base: md. 23/f). */
const VEHICLE_VAT = 2_000;
/** The rate of a vehicle another dealer sold with a special base (KDV oranları I-B/9). */
const DEALER_VAT = 100;

/** The report in a vehicle's file, as a sale reads it. */
type Report = { readonly number: string; readonly issuedOn: string | null };

/** What the sales' operations, papers and money read of a sale. */
/** A payment, with what of it was for the sale. */
type Paid = {
  readonly id: string;
  readonly number: string | null;
  readonly date: string;
  readonly method: string;
  readonly amount: number;
};
type DealPayment = Paid & { readonly isAdvance: boolean };
type DealRow = {
  readonly id: string;
  readonly stage: string;
  readonly tradein: string | null;
  readonly tradein_value: number | null;
};
/** What was paid for a sale; once it is delivered, what of each closed its debt. */
type DealMoney = {
  /** What was paid before the delivery: the down payments, and what a taken-back delivery left. */
  readonly taken: number;
  /** The down payments. */
  readonly advance: number;
  /** What was collected after the delivery, also when the delivery was taken back since. */
  readonly collected: number;
  readonly tradein: number;
  /** What the buyer's account already had for them. */
  readonly credit: number;
  /** What of the down payments and the trade-in is not this sale's: an older debt took it, or it is left. */
  readonly elsewhere: number;
  readonly payments: readonly DealPayment[];
};
type Deals = {
  readonly need: (id: string) => RecordServiceRow;
  readonly vehicleOf: (deal: RecordServiceRow) => RecordServiceRow;
  /** Who gets what of it, as it stands now. */
  readonly sharesOf: (deal: RecordServiceRow) => readonly DealShare[];
  /** Who got what when it was delivered, with their names. */
  readonly written: (id: string) => readonly (DealShare & {
    readonly id: string;
    readonly name: string;
  })[];
  readonly reportOf: (stockVehicle: string) => Report | null;
  /** Why the regulation asks no report and gives no warranty; empty: it does. */
  readonly exemption: (deal: RecordServiceRow, soldOn: string) => string;
  /** What was paid for it and with what. */
  readonly moneyOf: (deal: DealRow) => DealMoney;
  /** The account's credits that are the sale's own as it is delivered. */
  readonly creditsOf: (deal: string) => readonly string[];
  /** What is still to pay of an open sale. */
  readonly leftOf: (deal: RecordServiceRow) => number;
  /** What keeps it from being delivered on that notary day. */
  readonly missing: (deal: RecordServiceRow, notaryOn: string) => string[];
};

const createDeals = (world: TripWorld): Deals => {
  const { data } = world;
  const shares = data.db.prepare(
    `SELECT account_id AS account, share_pct AS share FROM trip_stock_share
     WHERE stock_vehicle_id = ? AND deleted_at IS NULL ORDER BY created_at, id`
  );
  const report = data.db.prepare(
    `SELECT a.number AS number, a.issued_on AS issuedOn FROM trip_stock_vehicle t, ${FILES}
       AND a.category = '${REPORT}' AND t.id = ? ORDER BY COALESCE(a.issued_on, '') DESC LIMIT 1`
  );
  const written = data.db.prepare(
    `SELECT t.id AS id, t.account_id AS account, t.role AS role, t.amount AS amount,
       ${accountName("t.account_id")} AS name
     FROM trip_deal_distribution t WHERE t.deal_id = ? AND t.deleted_at IS NULL
       AND t.reverses_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM trip_deal_distribution r WHERE r.reverses_id = t.id AND r.deleted_at IS NULL)
     ORDER BY t.created_at, t.id`
  );
  const vehicleOf = (deal: RecordServiceRow): RecordServiceRow =>
    world
      .record(STOCK_VEHICLE.id)
      .get(deal["vehicle"] as string) as RecordServiceRow;
  const reportOf = (stockVehicle: string): Report | null =>
    (report.get(stockVehicle) as Report | undefined) ?? null;
  const exemption = (deal: RecordServiceRow, soldOn: string): string => {
    const vehicle = vehicleOf(deal);
    return outsideRules(
      {
        modelYear: vehicle["model_year"] as number | null,
        km: vehicle["km"] as number | null,
      },
      soldOn
    );
  };
  // What closed a delivered sale's debt: the money's own movement, or the credit it came from.
  const closedBy = data.db.prepare(
    `SELECT m.id AS id, m.number AS number, m.date AS date, m.method AS method, m.kind AS kind,
       c.source_type AS type, c.source_id AS source, SUM(al.amount) AS amount
     FROM party_movement d
     JOIN party_allocation al ON al.debit_id = d.id AND al.reversal_of IS NULL AND al.reversed_by IS NULL
     JOIN party_movement c ON c.id = al.credit_id
     LEFT JOIN treasury_movement m ON c.source_type = 'treasury.movement' AND m.id = c.source_id
     WHERE d.source_type = '${TRIP_RECORD_TYPES.deal}' AND d.source_id = ? AND d.side = 'debit'
       AND d.reversal_of IS NULL AND d.reversed_by IS NULL
     GROUP BY c.id ORDER BY m.date, m.id`
  );
  // What was collected for a delivery that was taken back: the money its last debt was matched with
  // to the end (ids grow, so those matches ended after the last was made) and that still stands, but
  // for what was given back to the buyer since.
  const keptBy = data.db.prepare(
    `SELECT c.id AS credit, m.id AS id, m.number AS number, m.date AS date, m.method AS method,
       MIN(SUM(al.amount), c.amount - COALESCE((SELECT SUM(g.amount) FROM party_allocation g
         JOIN party_movement gd ON gd.id = g.debit_id
         WHERE g.credit_id = c.id AND gd.kind = 'payment'
           AND g.reversal_of IS NULL AND g.reversed_by IS NULL), 0)) AS amount
     FROM party_allocation al
     JOIN party_movement c ON c.id = al.credit_id AND c.reversed_by IS NULL
     JOIN treasury_movement m ON c.source_type = 'treasury.movement' AND m.id = c.source_id
       AND m.kind <> 'down_payment'
     JOIN party_allocation e ON e.id = al.reversed_by
     JOIN party_movement d ON d.id = al.debit_id
     WHERE d.id = (SELECT l.id FROM party_movement l
         WHERE l.source_type = '${TRIP_RECORD_TYPES.deal}' AND l.source_id = ? AND l.side = 'debit'
           AND l.reversal_of IS NULL AND l.reversed_by IS NOT NULL ORDER BY l.id DESC LIMIT 1)
       AND e.id > (SELECT MAX(n.id) FROM party_allocation n
         WHERE n.debit_id = d.id AND n.reversal_of IS NULL)
     GROUP BY c.id ORDER BY m.date, m.id`
  );
  const keptOf = (deal: string): (Paid & { readonly credit: string })[] =>
    (
      keptBy.all(deal) as unknown as (Paid & { readonly credit: string })[]
    ).filter(({ amount }) => amount > 0);
  const downsOf = (deal: string) =>
    downPayments(world, [{ type: TRIP_RECORD_TYPES.deal, id: deal }]);
  const moneyOf = (deal: DealRow): DealMoney => {
    const downs = downsOf(deal.id);
    const all = downs.reduce((sum, { amount }) => sum + amount, 0);
    const offered = deal.tradein_value ?? 0;
    const paid = (
      isAdvance: boolean,
      { amount, date, id, method, number }: Paid
    ): DealPayment => ({ amount, date, id, isAdvance, method, number });
    if (deal.stage !== "delivered") {
      const kept = keptOf(deal.id);
      const collected = kept.reduce((total, { amount }) => total + amount, 0);
      return {
        taken: all + collected,
        advance: all,
        collected,
        tradein: offered,
        credit: 0,
        elsewhere: 0,
        payments: [
          ...downs.map((row) => paid(true, row as Paid)),
          ...kept.map((row) => paid(false, row)),
        ],
      };
    }
    const closing = closedBy.all(deal.id) as (Paid & {
      kind: string | null;
      type: string | null;
      source: string | null;
    })[];
    const sum = (rows: readonly { readonly amount: number }[]): number =>
      rows.reduce((total, { amount }) => total + amount, 0);
    const closedHere = new Map(closing.map((row) => [row.id, row.amount]));
    const later = closing.filter(
      ({ id, kind }) => id !== null && kind !== "down_payment"
    );
    const parts = downs.map((row) => ({
      ...(row as Paid),
      amount: closedHere.get(row.id) ?? 0,
    }));
    const given =
      deal.tradein === null
        ? null
        : world.record(APPRAISAL.id).get(deal.tradein)?.["stock_vehicle"];
    const tradein = sum(
      closing.filter(
        ({ source, type }) =>
          type === TRIP_RECORD_TYPES.stockVehicle && source === given
      )
    );
    return {
      taken: all,
      advance: sum(parts),
      collected: sum(later),
      tradein,
      credit: sum(closing) - sum(parts) - sum(later) - tradein,
      elsewhere: all - sum(parts) + offered - tradein,
      payments: [
        ...parts.map((row) => paid(true, row)),
        ...later.map((row) => paid(false, row)),
      ],
    };
  };
  return {
    moneyOf,
    creditsOf: (deal) => [
      ...downsOf(deal).map(({ partyMovementId }) => partyMovementId as string),
      ...keptOf(deal).map(({ credit }) => credit),
    ],
    leftOf: (deal) =>
      Math.max(
        0,
        (deal["price"] as number) -
          ((deal["tradein_value"] ?? 0) as number) -
          moneyOf(deal as never).taken
      ),
    need: (deal) => {
      const row = world.record(DEAL.id).get(deal);
      if (row === null) throw tripError("NOT_FOUND", "Satış bulunamadı.");
      return row;
    },
    vehicleOf,
    sharesOf: (deal) => {
      const vehicle = vehicleOf(deal);
      return distribute({
        ownership: vehicle["ownership"] as "own",
        price: deal["price"] as number,
        cost: vehicle["cost"] as number,
        consignorPrice: (vehicle["consignor_price"] ?? 0) as number,
        consignor: vehicle["consignor"] as string,
        // A partnership has written its own share's account already; elsewhere nobody is owed it.
        gallery: world.setting<string>("stock.ownAccount"),
        shares: shares.all(vehicle.id) as {
          account: string;
          share: number;
        }[],
      });
    },
    written: (deal) =>
      written.all(deal) as unknown as ReturnType<Deals["written"]>,
    reportOf,
    exemption,
    missing: (deal, notaryOn) => {
      if (!world.hooks.papers.isAsked) return [];
      const vehicle = deal["vehicle"] as string;
      const lacking = missingFile(world, vehicle);
      if (exemption(deal, notaryOn) !== "" || lacking.includes(REPORT))
        return lacking;
      const issuedOn = reportOf(vehicle)?.issuedOn ?? null;
      return issuedOn !== null && isReportFresh(issuedOn, notaryOn)
        ? lacking
        : [...lacking, issuedOn === null ? REPORT_DATE : FRESH_REPORT];
    },
  };
};

/** Tells the till about a sale: its down payment, its debt, its invoice. */
const registerDealMoney = (world: TripWorld, deals: Deals): void => {
  /** The invoice of a delivered sale: the buyer's, or the owner's of a consigned vehicle. */
  const invoiceOf = (
    deal: RecordServiceRow
  ): ReturnType<MoneySource["invoice"]> => {
    const vehicle = deals.vehicleOf(deal);
    const origin = { type: TRIP_RECORD_TYPES.deal, id: deal.id };
    const isConsigned = vehicle["ownership"] === "consignment";
    const account = (
      isConsigned ? vehicle["consignor"] : deal["buyer"]
    ) as string;
    const price = deal["price"] as number;
    const amount = isConsigned
      ? price - (vehicle["consignor_price"] as number)
      : price;
    if (
      deal["stage"] !== "delivered" ||
      amount <= 0 ||
      invoicedOf(world, origin) > 0
    )
      return { account, lines: [] };
    const name = [
      vehicle["plate"],
      vehicle["title"],
      vehicle["vin"] === null ? "" : `şasi ${vehicle["vin"] as string}`,
    ]
      .filter(Boolean)
      .join(" · ");
    const line = invoiceLine(
      isConsigned ? `Aracılık hizmeti · ${name}` : name,
      amount,
      origin,
      { vatRate: isConsigned ? world.vatRate() : VEHICLE_VAT }
    );
    const bought = vehicle["purchase_document"] as string | null;
    if (isConsigned || bought === "invoice") return { account, lines: [line] };
    return {
      account,
      lines: [
        bought === "dealer_margin"
          ? {
              ...line,
              vatRate: DEALER_VAT as NonNullable<LineInput["vatRate"]>,
            }
          : {
              ...line,
              exemptionCode: USED_VEHICLE,
              specialVatBase: specialBase(
                price,
                vehicle["purchase_price"] as number
              ) as NonNullable<LineInput["specialVatBase"]>,
            },
      ],
    };
  };
  const source: MoneySource = {
    account: (id) => deals.need(id)["buyer"] as string,
    reference: (id) => deals.need(id)["code"] as string,
    subject: (id) => {
      const deal = deals.need(id);
      return `${deal["plate"] as string} ${deal["title"] as string} satışı`;
    },
    advanceFor: (id) => {
      const deal = deals.need(id);
      return `${deal["code"] as string} numaralı araç satışı (${deal["plate"] as string} ${deal["title"] as string})`;
    },
    isAdvance: (id) =>
      !["delivered", "cancelled"].includes(deals.need(id)["stage"] as string),
    checkPayment: (id, _method, amount) => {
      const deal = deals.need(id);
      if (deal["stage"] === "cancelled")
        throw tripError(
          "WRONG_STATUS",
          "İptal edilen satışa para alınmaz; müşterinin hesabından tahsil edin."
        );
      if (deal["stage"] === "delivered") return;
      const left = deals.leftOf(deal);
      if (amount > left)
        throw tripError(
          "INVALID",
          left === 0
            ? "Satış bedelinin tamamı alınmış."
            : `Tutar, satışın kalanını (${money(left)}) aşıyor.`,
          "amount"
        );
    },
    debts: (id) => [{ type: TRIP_RECORD_TYPES.deal, id }],
    invoice: (id) => invoiceOf(deals.need(id)),
  };
  world.hooks.moneySources.set(TRIP_RECORD_TYPES.deal, source);
  world.hooks.advances.push((buyer) =>
    (
      world.data.db
        .prepare(
          `SELECT id FROM trip_deal WHERE buyer_account_id = ?
             AND stage IN ('deposit','credit_pending','notary') AND deleted_at IS NULL`
        )
        .all(buyer) as { id: string }[]
    ).map(({ id }) => [{ type: TRIP_RECORD_TYPES.deal, id }])
  );
};

export type { Deals };
export { createDeals, registerDealMoney };
