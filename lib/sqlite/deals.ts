import type { LineInput } from "@handijitcom/domain-commercial-document";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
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
import type { MoneySource } from "./money-source";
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
  return {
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
    checkPayment: (id) => {
      if (deals.need(id)["stage"] === "cancelled")
        throw tripError(
          "WRONG_STATUS",
          "İptal edilen satışa para alınmaz; müşterinin hesabından tahsil edin."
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
