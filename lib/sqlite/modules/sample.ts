import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import { SAMPLE_CHANNELS } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { TRIP_MIGRATION_CHAIN } from "../chain";
import type { TripSampleScript } from "../sample-script";
import type { TripWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  world: TripWorld,
  script: TripSampleScript
): OperationTable => {
  const { clock, data, hooks, operations, ops, services, undo } = world;
  const sample = sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(TRIP_MIGRATION_CHAIN),
    clock,
    undo,
    // What is left on the accounts is what the company moved itself.
    afterClear: () => {
      services.treasury.rebuildBalances();
    },
    extra: {
      dataFile: (
        data.db
          .prepare("SELECT file FROM pragma_database_list WHERE name = 'main'")
          .get() as { file: string }
      ).file,
      attach: ({ document, file }) => {
        services.attachments.putFile(file);
        services.attachments.createDocument(document);
      },
      isTillNew: () =>
        data.db.prepare("SELECT 1 FROM treasury_session LIMIT 1").get() ===
        undefined,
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
  const [load, clear] = [SAMPLE_CHANNELS.load, SAMPLE_CHANNELS.clear].map(
    (channel) => sample[channel]
  ) as [OperationTable[string], OperationTable[string]];
  return {
    ...sample,
    [SAMPLE_CHANNELS.load]: (input) => {
      const answer = load(input);
      // The till, the bank and the POS it opened stay the company's: a day counted or money
      // taken on them after the sample is not the sample's to take away.
      data.db.exec(
        "DELETE FROM data_sample WHERE table_name IN ('treasury_account', 'treasury_balance')"
      );
      return answer;
    },
    [SAMPLE_CHANNELS.clear]: (input) => {
      // The sample's till day with the company's own money in it is the company's day.
      data.db.exec(
        `DELETE FROM data_sample WHERE table_name = 'treasury_session' AND row_id IN (
           SELECT m.session_id FROM treasury_movement m
            WHERE m.session_id IS NOT NULL AND m.id NOT IN (
              SELECT row_id FROM data_sample WHERE table_name = 'treasury_movement'))`
      );
      return clear(input);
    },
  };
};

export { sampleModule };
