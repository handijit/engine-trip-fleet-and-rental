import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import type { TodayFigures } from "../hooks";
import { nothing } from "../input";
import { REPORT_GROUPS, tripReports } from "../reports";
import type { TripWorld } from "../world";

/** `dashboard`: Bugün, and Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = ({
  clock,
  db,
  hooks,
  operations,
  outputs,
  program,
}: TripWorld): OperationTable => {
  registerReportFunctions(db.raw);
  const definitions = tripReports(program.term, clock.today);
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
    /** Bugün: the modules' figures, and what waits, the most pressing first. */
    "dashboard.today": operation({
      input: nothing,
      run: () => {
        const today = clock.today();
        const items = hooks.todayItems.flatMap((source) => source(today));
        return {
          day: today,
          figures: Object.assign(
            {},
            ...hooks.todayFigures.map((source) => source(today))
          ) as TodayFigures,
          items: [
            ...items.filter((item) => item.tone === "danger"),
            ...items.filter((item) => item.tone !== "danger"),
          ],
        };
      },
    }),
  });
};

export { dashboardModule };
