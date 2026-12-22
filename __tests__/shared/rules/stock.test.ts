import {
  areSharesWhole,
  stockDays,
  stockSummary,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

describe("a stock vehicle's figures", () => {
  it("count the day it came as the first", () => {
    expect(stockDays("2027-03-01", "2027-03-01")).toBe(1);
    expect(stockDays("2027-01-01", "2027-03-01")).toBe(60);
    expect(stockDays("2027-03-02", "2027-03-01")).toBe(1);
  });

  it("are the purchase and the expenses, and what each price leaves", () => {
    // S07: bought for 800.000, 30.000 of expenses, listed at 900.000.
    expect(
      stockSummary({
        purchasePrice: 80_000_000,
        consignorPrice: null,
        expenses: 3_000_000,
        listPrice: 90_000_000,
        minPrice: null,
      })
    ).toEqual({
      cost: 83_000_000,
      tiedCapital: 83_000_000,
      profitAtList: 7_000_000,
      profitAtMin: null,
    });
  });

  it("of a consigned one hold only its expenses", () => {
    expect(
      stockSummary({
        purchasePrice: null,
        consignorPrice: 50_000_000,
        expenses: 100_000,
        listPrice: null,
        minPrice: 50_000_000,
      })
    ).toEqual({
      cost: 50_100_000,
      tiedCapital: 100_000,
      profitAtList: null,
      profitAtMin: -100_000,
    });
    expect(
      stockSummary({
        purchasePrice: null,
        consignorPrice: null,
        expenses: 0,
        listPrice: null,
        minPrice: null,
      }).cost
    ).toBe(0);
  });

  it("need shares that make the whole", () => {
    expect(areSharesWhole([6_000, 4_000])).toBe(true);
    expect(areSharesWhole([6_000, 3_999])).toBe(false);
    expect(areSharesWhole([10_000])).toBe(false);
  });
});
