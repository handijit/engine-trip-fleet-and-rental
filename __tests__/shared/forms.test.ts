import {
  ALL_RECORDS,
  FORM_FIELDS,
  FORM_RECORDS,
  STOCK_VEHICLE,
  stockStepsOf,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

/** The names a form asks that its record cannot be given. */
const strangers = (record: string, fields: readonly string[]): string[] => {
  const definition = ALL_RECORDS.find(({ id }) => id === record);
  return fields.filter((name) => {
    const field = definition?.fields[name];
    return field === undefined || field.readOnly === true;
  });
};

describe("a form", () => {
  it("asks only what its record has", () => {
    for (const [form, fields] of Object.entries(FORM_FIELDS))
      expect([
        form,
        strangers(FORM_RECORDS[form as keyof typeof FORM_FIELDS], fields),
      ]).toEqual([form, []]);
  });

  it("asks everything a record cannot be saved without", () => {
    const asked = new Set<string>([
      ...FORM_FIELDS.customerNew,
      ...FORM_FIELDS.vehicleNew,
      ...FORM_FIELDS.vehicleExpense,
      // The page the expense is written on says whose it is.
      "vehicle",
    ]);
    for (const { id, fields } of ALL_RECORDS)
      if (["customer", "vehicle", "vehicle_expense"].includes(id))
        expect(
          Object.entries(fields)
            .filter(
              ([, field]) =>
                field.required === true && field.default === undefined
            )
            .map(([name]) => name)
            .filter((name) => !asked.has(name))
        ).toEqual([]);
  });

  it("of a vehicle bought asks by whose it is", () => {
    for (const ownership of ["own", "partnership", "consignment"])
      expect(
        strangers(
          STOCK_VEHICLE.id,
          stockStepsOf(ownership).flatMap(({ fields }) => fields)
        )
      ).toEqual([]);
    const asked = (ownership: string): string[] =>
      stockStepsOf(ownership).flatMap(({ fields }) => fields);
    expect(asked("consignment")).toContain("consignor");
    expect(asked("consignment")).not.toContain("purchase_price");
    expect(asked("partnership")).toContain("shares");
    expect(asked("unknown")).toContain("purchase_price");
  });
});
