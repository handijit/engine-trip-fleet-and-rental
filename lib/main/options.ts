import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  OUTPUT_NAMES,
  TRIP_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental";

type TripProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const tripProgramOptions = (
  program: TripProgramDefinition
): TripProgramOptions => ({
  ...engineProgramOptions({
    channels: TRIP_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { TripProgramOptions };
export { tripProgramOptions };
