import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import type { Trip } from "./trip";

type Named = { readonly id: string; readonly code: string };
/** What engine 1.0.8 answered of its file (`fixtures/write-published.mjs`). */
type Said = {
  readonly contracts: readonly (Named & {
    readonly total: number;
    readonly open: number;
  })[];
  readonly reservations: readonly (Named & { readonly quoted_total: number })[];
  readonly deals: readonly (Named & {
    readonly price: number;
    readonly paid: number;
    readonly left: number;
  })[];
  readonly invoices: readonly {
    readonly id: string;
    readonly payable: number;
  }[];
  readonly customers: readonly {
    readonly id: string;
    readonly name: string;
    readonly balance: number;
  }[];
  readonly shares: Readonly<Record<string, unknown>>;
  readonly ids: Readonly<
    Record<
      | "cut"
      | "drafted"
      | "long"
      | "manual"
      | "open"
      | "paid"
      | "reservation"
      | "sold",
      string
    >
  >;
};

const FIXTURES = join(import.meta.dirname, "..", "fixtures");

/** Puts the file a published engine wrote in the place of a test's, and opens it. */
const openPublished = (trip: Trip): Said => {
  const file = join(trip.directory, "data", "data.sqlite");
  for (const end of ["", "-wal", "-shm"])
    rmSync(`${file}${end}`, { force: true });
  writeFileSync(
    file,
    gunzipSync(readFileSync(join(FIXTURES, "published-1.0.8.sqlite.gz")))
  );
  trip.restart();
  return JSON.parse(
    readFileSync(join(FIXTURES, "published-1.0.8.json"), "utf8")
  ) as Said;
};

export { openPublished };
