import type { EventBus } from "@handijitcom/engine-kit";

/** What the engine tells its later modules, inside the write's transaction. */
type TripEvent =
  /** A vehicle came into the stock or its price fell: the wanted list looks for a match. */
  | { readonly type: "trip.stock.changed"; readonly stockVehicleId: string }
  /** Two cards became one, by their accounts. */
  | {
      readonly type: "trip.customer.merged";
      readonly from: string;
      readonly to: string;
    };

/** Something that waits on Bugün: a line with what it opens. */
type TodayItem = {
  /** The list the item is in (`documents`, `upkeep`, `stock-file`). */
  readonly group: string;
  readonly id: string;
  /** The record it opens. */
  readonly record: string;
  readonly title: string;
  readonly text: string;
  readonly tone: "danger" | "warning" | "info";
};

/** A figure of Bugün; a page names it and opens its list. */
type TodayFigures = Readonly<Record<string, number>>;

/**
 * The places a later module or a sector adds to an earlier one (engine document section 2): each
 * a list the earlier module reads when it answers.
 */
type TripHooks = {
  readonly events: EventBus<TripEvent>;
  readonly todayFigures: ((today: string) => TodayFigures)[];
  readonly todayItems: ((today: string) => readonly TodayItem[])[];
};

const createHooks = (events: EventBus): TripHooks => ({
  events: events as unknown as EventBus<TripEvent>,
  todayFigures: [],
  todayItems: [],
});

export type { TodayFigures, TodayItem, TripEvent, TripHooks };
export { createHooks };
