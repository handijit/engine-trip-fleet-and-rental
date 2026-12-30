import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import { barFiguresOf } from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";

import type { Route } from "./routes";

/** The bottom bar of a program: the figures of its modules, each opening the list it is of. */
const barOf = ({
  isModuleOn,
}: Pick<TripProgramDefinition, "isModuleOn">): ProgramBar<Route> => ({
  items: barFiguresOf(isModuleOn).map(({ route, ...figure }) => ({
    ...figure,
    open: route,
  })),
  read: (run) => run("dashboard.bar", {}),
});

export { barOf };
