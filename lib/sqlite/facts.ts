import type { DataContext } from "@handijitcom/data/sqlite";

import type { TripWorld } from "./world";

/**
 * The file for rows whose moments are business facts (a till's day, what a vehicle had cost when
 * it was sold): they are stamped with the company's moment, which a sample moves to its past.
 * Every other row keeps the file's own stamp.
 */
const factsOf = ({
  clock,
  data,
}: Pick<TripWorld, "clock" | "data">): DataContext => ({
  ...data,
  now: clock.now,
});

export { factsOf };
