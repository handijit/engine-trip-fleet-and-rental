import {
  ALL_RECORDS,
  APPRAISAL_FORM,
  FORM_FIELDS,
  FORM_RECORDS,
  STOCK_OWNERSHIPS,
  STOCK_VEHICLE,
  stockFormOf,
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
    for (const fields of Object.values(APPRAISAL_FORM))
      expect(strangers("appraisal", fields)).toEqual([]);
  });

  it("asks everything a record cannot be saved without", () => {
    // The page a form is opened on says these itself.
    const known: Readonly<Record<string, readonly string[]>> = {
      vehicle_expense: ["vehicle"],
    };
    const NEW = {
      customer: FORM_FIELDS.customerNew,
      vehicle: FORM_FIELDS.vehicleNew,
      vehicle_expense: FORM_FIELDS.vehicleExpense,
      reservation: FORM_FIELDS.reservationNew,
      chargeback: FORM_FIELDS.charge,
      deal: FORM_FIELDS.dealNew,
      wanted: FORM_FIELDS.wanted,
      employee: FORM_FIELDS.staff,
      appraisal: Object.values(APPRAISAL_FORM).flat(),
    } as Readonly<Record<string, readonly string[]>>;
    for (const { id, fields } of ALL_RECORDS) {
      const asked = NEW[id];
      if (asked === undefined) continue;
      expect([
        id,
        Object.entries(fields)
          .filter(
            ([name, field]) =>
              field.required === true &&
              field.default === undefined &&
              ![...asked, ...(known[id] ?? [])].includes(name)
          )
          .map(([name]) => name),
      ]).toEqual([id, []]);
    }
  });

  it("asks somewhere everything a record can be given", () => {
    const asked = new Map<string, string[]>();
    const ask = (record: string, fields: readonly string[]): void => {
      asked.set(record, [...(asked.get(record) ?? []), ...fields]);
    };
    for (const [form, fields] of Object.entries(FORM_FIELDS))
      ask(FORM_RECORDS[form as keyof typeof FORM_FIELDS], fields);
    for (const fields of Object.values(APPRAISAL_FORM))
      ask("appraisal", fields);
    // "Araç al" asks by whose the vehicle is.
    for (const { value } of STOCK_OWNERSHIPS)
      ask("stock_vehicle", Object.values(stockFormOf(value)).flat());
    // Given elsewhere than in a form of names.
    const elsewhere: Readonly<Record<string, readonly string[]>> = {
      // Its sketch is drawn.
      appraisal: ["findings"],
      // "Riskli işaretle" asks why.
      customer: ["risky", "risk_reason"],
      // The day it is issued.
      invoice: ["date"],
      // The vehicle bought from its appraisal.
      stock_vehicle: ["appraisal"],
      // The page it is opened on.
      vehicle_expense: ["vehicle"],
    };
    // Small lists whose form asks the whole record, and the price list, a table of its own.
    const whole = ["rental_extra_item", "rental_price", "vehicle_class"];
    const left = ALL_RECORDS.filter(({ id }) => !whole.includes(id))
      .map(({ id, fields }) => [
        id,
        Object.entries(fields)
          .filter(
            ([name, field]) =>
              field.readOnly !== true &&
              ![...(asked.get(id) ?? []), ...(elsewhere[id] ?? [])].includes(
                name
              )
          )
          .map(([name]) => name),
      ])
      .filter(([, names]) => (names as string[]).length > 0);
    expect(Object.fromEntries(left)).toEqual({});
  });

  it("of a vehicle bought asks by whose it is", () => {
    const asked = (ownership: string): string[] => {
      const { fields, more } = stockFormOf(ownership);
      return [...fields, ...more];
    };
    for (const ownership of ["own", "partnership", "consignment"])
      expect(strangers(STOCK_VEHICLE.id, asked(ownership))).toEqual([]);
    expect(asked("consignment")).toContain("consignor");
    expect(asked("consignment")).not.toContain("purchase_price");
    expect(asked("partnership")).toContain("shares");
    expect(asked("unknown")).toContain("purchase_price");
  });
});
