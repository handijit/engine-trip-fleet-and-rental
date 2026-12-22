import { daysBetween } from "@handijitcom/date";

type StockFigures = {
  /** Null for a consigned vehicle: the gallery has not bought it. */
  readonly purchasePrice: number | null;
  /** What its owner is paid when a consigned vehicle is sold. */
  readonly consignorPrice: number | null;
  /** The expenses without their VAT, those taken back left out. */
  readonly expenses: number;
  readonly listPrice: number | null;
  readonly minPrice: number | null;
};

type StockSummary = {
  /** What the vehicle costs the gallery when it is sold. */
  readonly cost: number;
  /** The gallery's own money in it: a consigned vehicle holds only its expenses. */
  readonly tiedCapital: number;
  readonly profitAtList: number | null;
  readonly profitAtMin: number | null;
};

/** Days in stock: the day it came is the first. */
const stockDays = (acquiredOn: string, until: string): number =>
  Math.max(0, daysBetween(acquiredOn, until)) + 1;

/** A stock vehicle's cost, the money it holds and what is left at each price. */
const stockSummary = (figures: StockFigures): StockSummary => {
  const bought = figures.purchasePrice ?? 0;
  const cost =
    (figures.purchasePrice ?? figures.consignorPrice ?? 0) + figures.expenses;
  const left = (price: number | null): number | null =>
    price === null ? null : price - cost;
  return {
    cost,
    tiedCapital: bought + figures.expenses,
    profitAtList: left(figures.listPrice),
    profitAtMin: left(figures.minPrice),
  };
};

/** Whether partners' shares (`Pct2`) make the whole vehicle (engine document section 3.4/6). */
const areSharesWhole = (shares: readonly number[]): boolean =>
  shares.length > 1 && shares.reduce((sum, share) => sum + share, 0) === 10_000;

export type { StockFigures, StockSummary };
export { areSharesWhole, stockDays, stockSummary };
