import type { RuleRow } from "@handijitcom/domain-pricing";
import {
  fillListing,
  isWeekend,
  priceIssues,
  priceLines,
  priceRows,
  tierOf,
  unknownMarks,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { describe, expect, it } from "vitest";

const line = (
  classId: string,
  season: string | null,
  first: number | null
) => ({
  classId,
  season,
  prices: [first, null, 900, null, 700],
  weekend: first === null ? null : 50,
});

describe("the price list", () => {
  it("has a step for every length", () => {
    expect(
      [1, 3, 4, 7, 14, 29, 30, 400].map((days) => tierOf(days).field)
    ).toEqual([
      "days_1",
      "days_1",
      "days_4",
      "days_7",
      "days_14",
      "days_14",
      "days_30",
      "days_30",
    ]);
    expect(["2026-12-25", "2026-12-26", "2026-12-27"].map(isWeekend)).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("becomes the tariff's rows and reads back the same", () => {
    const lines = [
      line("a", null, 1_000),
      line("a", "yaz", null),
      line("b", null, 1_200),
    ];
    const rows = priceRows(lines, ({ classId }) => classId.toUpperCase());
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({
      label: "A, 1–3 gün",
      when: { class: "a", season: "none" },
    });
    // The package answers a row's conditions as lists.
    const read = rows.map((row) => ({
      ...row,
      when: Object.fromEntries(
        Object.entries(row.when ?? {}).map(([key, value]) => [key, [value]])
      ),
    })) as unknown as RuleRow[];
    expect(priceLines(read)).toEqual(lines);
  });

  it("refuses a line written twice and one without a price", () => {
    const empty = { ...line("b", null, null), prices: Array(5).fill(null) };
    expect(
      priceIssues([
        line("a", null, 1),
        line("a", null, 2),
        line("a", "yaz", 2),
        empty,
      ]).map(({ field }) => field)
    ).toEqual(["lines.1.season", "lines.3.days_1"]);
  });
});

describe("a listing's text", () => {
  const values = {
    marka: "Fiat",
    model: "Egea",
    tip: "",
    yıl: "2021",
    km: "",
    yakıt: "Dizel",
    vites: "",
    renk: "",
    donanım: "",
    boya: "",
    hasar: "Yok",
    fiyat: "",
    firma: "Kaya Oto",
    telefon: "",
  };
  it("leaves out what nothing fills", () => {
    expect(
      fillListing(
        "{yıl} {marka} {model} {tip} satılık\nKm: {km} · Yakıt: {yakıt} · Renk: {renk}\nDonanım: {donanım}\n\nHasar: {hasar} {başka}\nTeşekkürler",
        values
      )
    ).toBe(
      "2021 Fiat Egea satılık\nYakıt: Dizel\n\nHasar: Yok {başka}\nTeşekkürler"
    );
  });
  it("knows a mark nothing fills", () => {
    expect(unknownMarks("{marka} {fiat}")).toEqual(["fiat"]);
  });
});
