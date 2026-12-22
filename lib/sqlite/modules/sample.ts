import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { TRIP_MIGRATION_CHAIN } from "../chain";
import type { TripSampleScript } from "../sample-parts";
import type { TripWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, hooks, operations, ops, undo }: TripWorld,
  script: TripSampleScript
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(TRIP_MIGRATION_CHAIN),
    clock,
    undo,
    extra: {
      withoutPapers: (work) => {
        hooks.papers.isAsked = false;
        try {
          work();
        } finally {
          hooks.papers.isAsked = true;
        }
      },
    },
  });

export { sampleModule };
