import { daysBetween } from "@handijitcom/date";

/** An age and a km over which a used vehicle's report and warranty are not asked (Ticaret Yön. md. 16, 17). */
const MAX_AGE = 8;
const MAX_KM = 160_000;
/** The days before the sale its expert report may be from (md. 16). */
const REPORT_DAYS = 10;
const WHOLE = 10_000;
/** The general rate as a part of the price that has it inside. */
const VAT_PARTS = 120;

type VehicleAge = {
  readonly modelYear: number | null;
  readonly km: number | null;
};

/** Why the regulation leaves a vehicle out of the report and the warranty; empty: it does not. */
const outsideRules = (
  { modelYear, km }: VehicleAge,
  soldOn: string
): string => {
  const age = modelYear === null ? 0 : Number(soldOn.slice(0, 4)) - modelYear;
  if (age > MAX_AGE) return `araç ${String(MAX_AGE)} yaşın üstünde`;
  return (km ?? 0) > MAX_KM
    ? `araç ${MAX_KM.toLocaleString("tr")} kilometrenin üstünde`
    : "";
};

/** Whether a report of this day may stand for a sale of that day. */
const isReportFresh = (issuedOn: string, soldOn: string): boolean => {
  const days = daysBetween(issuedOn, soldOn);
  return days >= 0 && days <= REPORT_DAYS;
};

type DealTerms = {
  readonly ownership: "consignment" | "own" | "partnership";
  readonly price: number;
  /** What the vehicle cost with its expenses; a consigned one's expenses only. */
  readonly cost: number;
  readonly consignorPrice: number;
  /** `Pct2` of the price. */
  readonly commission: number;
  readonly consignor: string;
  readonly gallery: string;
  /** Every owner with their share (`Pct2`), the gallery among them. */
  readonly shares: readonly {
    readonly account: string;
    readonly share: number;
  }[];
};

type DealShare = {
  readonly account: string;
  readonly role: "commission" | "consignor" | "gallery" | "partner";
  readonly amount: number;
};

/**
 * Who gets what of a sale (engine document section 3.4/6). The profit of a shared vehicle, or its
 * loss, goes by the shares and the kuruş left over to the largest; a consigned one pays its owner
 * and the rest is the gallery's: its commission and what is over it.
 */
const distribute = (deal: DealTerms): readonly DealShare[] => {
  const { price, gallery } = deal;
  if (deal.ownership === "consignment") {
    const commission = Math.round((price * deal.commission) / WHOLE);
    return [
      {
        account: deal.consignor,
        role: "consignor",
        amount: deal.consignorPrice,
      },
      { account: gallery, role: "commission", amount: commission },
      {
        account: gallery,
        role: "gallery",
        amount: price - deal.consignorPrice - commission,
      },
    ];
  }
  const profit = price - deal.cost;
  if (deal.ownership === "own")
    return [{ account: gallery, role: "gallery", amount: profit }];
  const parts = deal.shares.map(({ share }) =>
    Math.trunc((profit * share) / WHOLE)
  );
  const rest = profit - parts.reduce((sum, part) => sum + part, 0);
  const largest = deal.shares.reduce(
    (best, { share }, index, all) =>
      share > (all[best] as { share: number }).share ? index : best,
    0
  );
  return deal.shares.map(({ account }, index) => ({
    account,
    role: account === gallery ? "gallery" : "partner",
    amount: (parts[index] as number) + (index === largest ? rest : 0),
  }));
};

/**
 * The VAT base of a used vehicle bought without VAT, without VAT itself: what the sale leaves over
 * the purchase (KDV Kanunu md. 23/f); a sale at a loss has none.
 */
const specialBase = (price: number, bought: number): number =>
  Math.round((Math.max(0, price - bought) * 100) / VAT_PARTS);

export type { DealShare, DealTerms, VehicleAge };
export {
  distribute,
  isReportFresh,
  MAX_AGE,
  MAX_KM,
  outsideRules,
  specialBase,
};
