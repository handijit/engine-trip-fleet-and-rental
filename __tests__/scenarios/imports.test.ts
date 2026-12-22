import { suggestMapping, wireRows } from "@handijitcom/data";
import { recordImportFields, TRANSFER_CHANNELS } from "@handijitcom/engine-kit";
import { defineTripProgram } from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

import { ALL_RECORDS, isImported } from "../../lib/shared/records";
import { ENGINE_TERMS } from "../../lib/shared/terms";
import { excelRow, IMPORT_FILES, typedRow } from "../support/imports";
import type { ImportFile } from "../support/imports";
import { openTrip } from "../support/trip";

/** The file as the import screen sends it: the columns found by their headers. */
const requestOf = (
  file: ImportFile,
  row: readonly (string | number | Date)[]
) => {
  const definition = ALL_RECORDS.find(
    ({ channel }) => channel === file.channel
  );
  if (definition === undefined) throw new Error(file.channel);
  const fields = recordImportFields(definition, (label) =>
    typeof label === "string"
      ? label
      : (ENGINE_TERMS.words[label.term] ?? label.term)
  );
  return {
    fileName: "liste.xlsx",
    rows: wireRows([row], { withTime: true }),
    mapping: suggestMapping(file.headers, fields),
  };
};

it("has a file of every kind the import offers", () => {
  expect(IMPORT_FILES.map(({ channel }) => channel).sort()).toEqual(
    ALL_RECORDS.filter(isImported)
      .map(({ channel }) => channel)
      .sort()
  );
});

it("offers a program without rentals no fleet, which it would show nowhere", () => {
  const trip = openTrip({
    program: defineTripProgram({
      id: "gallery",
      name: "Galeri",
      glyph: "program-frame",
      modules: [
        "core",
        "party",
        "attachments",
        "billing",
        "vehicles",
        "upkeep",
        "stock",
        "transfer",
      ],
    }),
  });
  const kinds = trip
    .call<{ kind: string }[]>(TRANSFER_CHANNELS.kinds)
    .map(({ kind }) => kind);
  expect(kinds.sort()).toEqual([
    "party.account",
    "stock.vehicle",
    "vehicles.expense",
  ]);
});

it("takes an expense of a vehicle in stock, by its plate", () => {
  const trip = openTrip();
  trip.stock({ plate: "34 ABC 123" });
  const file = IMPORT_FILES.find(
    ({ channel }) => channel === "vehicles.expense"
  ) as ImportFile;
  const request = requestOf(file, typedRow(file));
  expect(trip.answer("vehicles.expense:import-preview", request)).toMatchObject(
    { errorCount: 0, createCount: 1 }
  );
  trip.answer("vehicles.expense:import-commit", request);
  expect(trip.list("vehicles.expense").rows).toContainEqual(
    expect.objectContaining(file.kept)
  );
  // Nor is a vehicle nobody has found.
  const other = requestOf(
    file,
    typedRow(file).map((cell) => (cell === "34 ABC 123" ? "34 YOK 1" : cell))
  );
  expect(trip.answer("vehicles.expense:import-preview", other)).toMatchObject({
    errorCount: 1,
  });
});

describe.each(IMPORT_FILES)("a file of $label", (file) => {
  const bring = (row: readonly (string | number | Date)[]): void => {
    const trip = openTrip();
    trip.vehicle(trip.vehicleClass("Ekonomi"), { plate: "34 ABC 123" });
    const before = trip.list(file.channel).total;
    const request = requestOf(file, row);
    expect(
      trip.answer(`${file.channel}:import-preview`, request)
    ).toMatchObject({ errorCount: 0 });
    const { batchId } = trip.answer<{ batchId: number }>(
      `${file.channel}:import-commit`,
      request
    );
    expect(trip.list(file.channel).rows).toContainEqual(
      expect.objectContaining(file.kept)
    );
    expect(trip.answer(`${file.channel}:import-undo`, batchId)).toMatchObject({
      ok: true,
      skipped: [],
    });
    expect(trip.list(file.channel).total).toBe(before);
  };
  it("is brought in and taken back as typed text (CSV)", () => {
    bring(typedRow(file));
  });
  it("is brought in and taken back in Excel's dates and numbers", () => {
    bring(excelRow(file));
  });
});
