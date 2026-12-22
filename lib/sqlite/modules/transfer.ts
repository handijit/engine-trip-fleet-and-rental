import {
  ALL_RECORDS,
  isExported,
  isImported,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { transferOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { TripWorld } from "../world";

/** `transfer`: the records as one Excel file, and those a spreadsheet brings in. */
const transferModule = ({
  context,
  operations,
  ops,
  program,
}: TripWorld): OperationTable => {
  // A program without rentals has no list of a fleet: its vehicles are those in stock, and a fleet
  // brought in would be seen nowhere.
  const records = ALL_RECORDS.filter(
    ({ id }) => id !== VEHICLE.id || program.isModuleOn("rental")
  );
  return transferOps(operations, {
    exports: records.filter(isExported),
    imports: records.filter(isImported),
    ops,
    journal: context.journal,
    term: program.term,
  });
};

export { transferModule };
