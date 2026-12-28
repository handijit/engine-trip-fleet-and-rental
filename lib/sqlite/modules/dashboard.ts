import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { barFigures } from "../bar";
import type { TodayFigures, TodayItem, TodayState } from "../hooks";
import { nothing } from "../input";
import { REPORT_GROUPS, tripReports } from "../reports";
import type { TripWorld } from "../world";

/** Bugün's order: what is late or missing, what comes near, then what waits without a day. */
const BY_PRESSURE: readonly (readonly TodayState[])[] = [
  ["late", "missing"],
  ["near"],
  ["waiting"],
];

/**
 * Where a line stands among those as pressing: the oldest day and hour first. What is missing has
 * no day and stays on top; one that is over by its km alone comes after those that say a day.
 */
const placeOf = ({ due, isMissing = false }: TodayItem): string =>
  due ?? (isMissing ? "" : "9999");

/** The most lines Bugün answers with; a list's own line is always among them. */
const TODAY_LINES = 200;

/** `dashboard`: Bugün, and Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = (world: TripWorld): OperationTable => {
  const { clock, db, hooks, operations, outputs, program, wallNow } = world;
  registerReportFunctions(db.raw);
  const definitions = tripReports(world);
  const reports = createReportOperations({
    db: db.raw,
    definitions: () => definitions,
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    /** The bottom bar: read again after every save and when the day turns. */
    "dashboard.bar": operation({
      input: nothing,
      run: () =>
        barFigures(world, () => {
          const { totals } = reports.operations["dashboard.report.page"].run({
            id: "stock",
            request: { filters: { status: "Satışta" } },
          });
          return totals?.["capital"]?.value ?? 0;
        }),
    }),
    /** Bugün: the modules' figures, and what waits, the most pressing first. */
    "dashboard.today": operation({
      input: nothing,
      run: () => {
        const today = clock.today();
        const now = wallNow();
        // The one place that says it: a line without a day is never late nor coming near.
        const stateOf = ({
          due,
          isMissing = false,
          isOver = false,
        }: TodayItem): TodayState => {
          if (isOver) return "late";
          if (due === null) return isMissing ? "missing" : "waiting";
          return due < now.slice(0, due.length) ? "late" : "near";
        };
        const parts = hooks.today.map((source) => source(today));
        const items = parts
          .flatMap((part) => part.items ?? [])
          .map((item) => ({ ...item, state: stateOf(item) }));
        const ordered = BY_PRESSURE.flatMap((states) =>
          items
            .filter(({ state }) => states.includes(state))
            // Of the same moment they stand as their modules gave them.
            .sort((one, other) => {
              const [a, b] = [placeOf(one), placeOf(other)];
              return a === b ? 0 : a < b ? -1 : 1;
            })
        );
        const lists = ordered.filter(({ isList }) => isList === true);
        const shown = new Set([
          ...ordered
            .filter(({ isList }) => isList !== true)
            .slice(0, TODAY_LINES - lists.length),
          ...lists,
        ]);
        return {
          day: today,
          figures: Object.assign(
            {},
            ...parts.map(({ figures }) => figures)
          ) as TodayFigures,
          items: ordered.filter((item) => shown.has(item)),
          /** How many wait, those not answered with too. */
          total: ordered.length,
        };
      },
    }),
  });
};

export { dashboardModule };
