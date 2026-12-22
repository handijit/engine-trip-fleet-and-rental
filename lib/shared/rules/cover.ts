/** How the renter is covered for damage (`trip_rental_contract.cover_kind`). */
type CoverKind = "kasko" | "own_cover";

type Cover = {
  readonly kind: CoverKind;
  readonly isConsumer: boolean;
  /** The casco policy's deductible, in kuruş. */
  readonly deductible: number;
};

/** Whether a contract asks for the deductible at all: a consumer is never shown the field. */
const hasDeductible = ({
  kind,
  isConsumer,
}: Omit<Cover, "deductible">): boolean => kind === "kasko" && !isConsumer;

/**
 * Whether the cover may be written: a deductible stands only in a commercial renter's contract
 * under a casco policy (engine document section 3.4/10; Kiralama Yön. md. 10/3-g, 16/10).
 */
const isCoverAllowed = (cover: Cover): boolean =>
  cover.deductible === 0 || (cover.deductible > 0 && hasDeductible(cover));

/** What of the deductible a renter owes for a damage of theirs: nothing without the right to it. */
const deductibleOwed = (cover: Cover, damage: number): number =>
  hasDeductible(cover) ? Math.min(cover.deductible, damage) : 0;

export type { Cover, CoverKind };
export { deductibleOwed, hasDeductible, isCoverAllowed };
