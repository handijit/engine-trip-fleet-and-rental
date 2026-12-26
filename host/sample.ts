import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sample";
import type { TripSampleScript } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";

import { PROGRAM } from "./program";

/** The host's sample: the rental program's and the gallery's, one after the other; of a part, its own. */
export const SAMPLE: TripSampleScript = (call, context) => {
  if (PROGRAM.isModuleOn("rental")) RENTAL_SAMPLE(call, context);
  if (PROGRAM.isModuleOn("deals")) GALLERY_SAMPLE(call, context);
};
