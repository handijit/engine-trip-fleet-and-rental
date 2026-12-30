// A report's columns, the hidden ones of "Sütunlar" too, and its filters speak the program's words.
import { scanText } from "@handijitcom/qa";
import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { openTrip } from "../support/trip";

type Labelled = { readonly label: string };
type Definition = {
  readonly title: string;
  readonly columns: readonly Labelled[];
  readonly filters: readonly Labelled[];
  readonly groupings?: readonly Labelled[];
};

it("says no word of the books in any report", () => {
  const trip = openTrip({ program: PROGRAM });
  const found = trip
    .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
    .flatMap(({ reports }) => reports)
    .flatMap(({ id }) => {
      const {
        definition: { title, columns, filters, groupings = [] },
      } = trip.call<{ definition: Definition }>("dashboard.report.get", { id });
      const texts = [
        title,
        ...[...columns, ...filters, ...groupings].map(({ label }) => label),
      ];
      return texts.flatMap((text) =>
        scanText([{ text, where: id }] as never).map(
          ({ message }) => `${id}: ${text}: ${message}`
        )
      );
    });
  expect(found).toEqual([]);
});
