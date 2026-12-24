import {
  expenseVat,
  isVatFar,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

describe("an expense's VAT", () => {
  it("is of the company's rate, and none for a policy or the vehicle tax", () => {
    expect(expenseVat("maintenance", 350_000, 2_000)).toBe(70_000);
    expect(expenseVat(null, 100, 2_000)).toBe(20);
    expect(expenseVat("insurance", 350_000, 2_000)).toBe(0);
    expect(expenseVat("tax", 350_000, 2_000)).toBe(0);
  });

  it("is asked about when it differs by more than 1 TL", () => {
    expect(isVatFar(20_000, 20_100)).toBe(false);
    expect(isVatFar(20_000, 19_899)).toBe(true);
  });
});
