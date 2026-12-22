import {
  GALLERY_SAMPLE,
  RENTAL_SAMPLE,
} from "@handijitcom/engine-trip-fleet-and-rental/sqlite";
import type { TripSampleScript } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";

/** The host's sample: the rental program's and the gallery's, one after the other. */
export const SAMPLE: TripSampleScript = (call, context) => {
  RENTAL_SAMPLE(call, context);
  GALLERY_SAMPLE(call, context);
};
