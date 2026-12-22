import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import type { TripProgramDefinition } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  ATTACHMENTS_CHANNEL,
  OUTPUT_NAMES,
  TRIP_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { app, nativeImage, shell } from "electron";

type TripProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "jobs" | "outputs">> &
  Pick<ProgramOptions, "extension">;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the files kept beside a vehicle or a customer, the outputs' names
 * and the night's job.
 */
const tripProgramOptions = (
  program: TripProgramDefinition
): TripProgramOptions => ({
  ...engineProgramOptions({
    channels: TRIP_CHANNELS,
    mainWrites: [ATTACHMENTS_CHANNEL],
    modules: program.modules,
  }),
  ...(program.isModuleOn("attachments")
    ? {
        extension: createAttachmentExtension({
          channel: ATTACHMENTS_CHANNEL,
          electron: { app, nativeImage, shell },
        }),
      }
    : {}),
  // What is near its day is read from the days themselves; only the long rentals' months are written.
  jobs: (data) =>
    createOperationJobs(
      data,
      [
        {
          channel: "rental.longTerm.accrue",
          label: "Uzun dönem kira",
          schedule: { kind: "daily", at: "06:00" },
          module: "rental",
        },
      ],
      program.modules
    ),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { TripProgramOptions };
export { tripProgramOptions };
