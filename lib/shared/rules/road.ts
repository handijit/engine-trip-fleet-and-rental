/** A renter's time with a vehicle: from its handover until it came back, or still. */
type Stay = {
  readonly line: string;
  readonly from: string;
  readonly to: string | null;
};

/**
 * The rental a toll or a fine is of: the one whose renter had the vehicle at that minute. The
 * planned times say nothing of it; a vehicle in the yard is nobody's, null.
 */
const stayAt = (stays: readonly Stay[], at: string): string | null =>
  stays.find(({ from, to }) => from <= at && (to === null || at < to))?.line ??
  null;

export type { Stay };
export { stayAt };
