import type { WriteEvent } from "@handijitcom/data/sqlite";
import { tripError } from "@handijitcom/engine-trip-fleet-and-rental";

/**
 * The closed day's lock: a closing stays as it was counted, whoever writes (an operation, an
 * undo, an import). Its money needs no lock of its own: a till's movement is a ledger row, taken
 * back only by a row of an open day.
 */
const createDayLock =
  () =>
  ({ previous, table }: WriteEvent): void => {
    if (table.name === "treasury_session" && previous?.["status"] === "closed")
      throw tripError(
        "PERIOD_LOCKED",
        "Bu günün kasası kapandı; kapanmış gün değişmez."
      );
  };

export { createDayLock };
