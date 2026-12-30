import type { EventBus } from "@handijitcom/engine-kit";

import type { MoneySource, SourceRef } from "./money-source";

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
  /** What it is about in money, in kuruş: a deposit to give back, an instalment to collect. */
  readonly amount?: number;
  /** The day or the moment it is waited for (`2026-12-26`, `2026-12-26T14:00`); null: it has none. */
  readonly due: string | null;
  /** What it waited for came by another measure than a day: a vehicle's km. */
  readonly isOver?: boolean;
  /** Something the record must have is not there: pressing without a day. */
  readonly isMissing?: boolean;
  /** It stands for a whole list, which opens from here: never left out, however many lines wait. */
  readonly isList?: boolean;
};

/** What a line of Bugün is: late, lacking something, coming near, or waiting without a day. */
type TodayState = "late" | "missing" | "near" | "waiting";

/** A maintenance waited for: by its day, by its km or by both. */
type MaintenanceDue = {
  readonly id: string;
  readonly plate: string;
  readonly title: string;
  readonly name: string;
  readonly dueOn: string | null;
  readonly nextKm: number | null;
};

/** A figure of Bugün; a page names it and opens its list. */
type TodayFigures = Readonly<Record<string, number>>;

/** What a module has for Bugün, both of it from one reading. */
type TodayPart = {
  readonly figures?: TodayFigures;
  readonly items?: readonly TodayItem[];
};

/** A document that left the program, and how. */
type HandedOut = {
  readonly output: string;
  readonly record: string;
  readonly by: "pdf" | "print";
};

/**
 * The places a later module or a sector adds to an earlier one (engine document section 2): each
 * a list the earlier module reads when it answers.
 */
type TripHooks = {
  readonly events: EventBus<TripEvent>;
  readonly today: ((today: string) => TodayPart)[];
  /** Whether the company's facts and a vehicle's files are asked for; only the sample does without. */
  readonly papers: { isAsked: boolean };
  /** Told of each document handed out, before it is kept: printed on paper, or saved as a PDF. */
  readonly handedOut: ((item: HandedOut) => void)[];
  /** The maintenance due within some days, for Raporlar. */
  readonly maintenance: ((withinDays: number) => readonly MaintenanceDue[])[];
  /** The records money is taken for, by their type (`TRIP_RECORD_TYPES`). */
  readonly moneySources: Map<string, MoneySource>;
  /**
   * An account's records that may still hold money paid ahead of their debt, each with all its
   * money may have been taken for: what no debt has used yet stands on that record's papers alone.
   */
  readonly advances: ((account: string) => readonly (readonly SourceRef[])[])[];
  /** Why an account's debts may not be paid in cash; null: nothing against it. */
  readonly cashGuards: ((account: string) => string | null)[];
  /**
   * What follows an account's money: called before it moves, and what that answers after it, so a
   * record that waited for the money ends and one that no longer has it opens again.
   */
  readonly closings: ((account: string) => () => void)[];
};

const createHooks = (events: EventBus): TripHooks => ({
  events: events as unknown as EventBus<TripEvent>,
  today: [],
  papers: { isAsked: true },
  handedOut: [],
  maintenance: [],
  moneySources: new Map(),
  advances: [],
  cashGuards: [],
  closings: [],
});

export type {
  MaintenanceDue,
  TodayFigures,
  TodayItem,
  TodayState,
  TripEvent,
  TripHooks,
};
export { createHooks };
