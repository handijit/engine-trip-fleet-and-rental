import { addDays } from "@handijitcom/date";
import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sample";
import type { TripSampleScript } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";

import { PROGRAM } from "./program";

/** The host's sample: the rental program's and the gallery's, one after the other; of a part, its own. */
export const SAMPLE: TripSampleScript = (call, context) => {
  // The rental's transfers would open the bank empty before the gallery's money is in it.
  if (PROGRAM.isModuleOn("deals"))
    context.openBank(3_000_000_000, addDays(context.today, -141));
  if (PROGRAM.isModuleOn("rental")) RENTAL_SAMPLE(call, context);
  if (PROGRAM.isModuleOn("deals")) GALLERY_SAMPLE(call, context);
};
