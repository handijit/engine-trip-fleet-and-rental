import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  OUTPUT_NAMES,
  TRIP_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { ATTACHMENTS_WRITE, attachmentsExtension } from "./attachments";

type TripProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">> &
  Pick<ProgramOptions, "extension">;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the files kept beside a vehicle or a customer
 * and the outputs' names.
 */
const tripProgramOptions = (
  program: TripProgramDefinition
): TripProgramOptions => ({
  ...engineProgramOptions({
    channels: TRIP_CHANNELS,
    mainWrites: [ATTACHMENTS_WRITE],
    modules: program.modules,
  }),
  ...(program.isModuleOn("attachments")
    ? { extension: attachmentsExtension }
    : {}),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { TripProgramOptions };
export { tripProgramOptions };
