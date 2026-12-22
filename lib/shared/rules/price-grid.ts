import type { RuleRow, RuleRowInput } from "@handijitcom/domain-pricing";
import type { FieldIssue } from "@handijitcom/data";

/** The price list's code: a program has one, general to every renter. */
const TARIFF_CODE = "kira";
/** The season of a day in none of the user's seasons. */
const NO_SEASON = "none";

/** The steps of length: the whole rental's days pick one, and it prices every day. */
const DAY_TIERS = Object.freeze([
  { field: "days_1", label: "1–3 gün", from: 1, to: 3 },
  { field: "days_4", label: "4–6 gün", from: 4, to: 6 },
  { field: "days_7", label: "7–13 gün", from: 7, to: 13 },
  { field: "days_14", label: "14–29 gün", from: 14, to: 29 },
  { field: "days_30", label: "30 gün ve üzeri", from: 30, to: null },
] as const);

/** What a price depends on (`createPricingService` `dimensions`). */
const PRICE_DIMENSIONS = Object.freeze([
  { key: "class", label: "Araç sınıfı", kind: "choice" },
  { key: "season", label: "Sezon", kind: "choice" },
  { key: "day_type", label: "Gün", kind: "choice" },
  {
    key: "days",
    label: "Gün sayısı",
    kind: "measure",
    unit: "gün",
    whole: true,
  },
] as const);

/** One line of the price list: a class in a season, a day's price for each step in kuruş. */
type PriceLine = {
  readonly classId: string;
  /** A season's code, or null for the days in no season. */
  readonly season: string | null;
  /** In the steps' order; null: this length has no price. */
  readonly prices: readonly (number | null)[];
  /** Added on Saturday and Sunday to a rental of the first step. */
  readonly weekend: number | null;
};

const QTY = 10_000;

/** The step a number of days is in. */
const tierOf = (days: number): (typeof DAY_TIERS)[number] =>
  DAY_TIERS.find(
    ({ to }) => to === null || days <= to
  ) as (typeof DAY_TIERS)[number];

/** Saturday or Sunday. */
const isWeekend = (day: string): boolean =>
  [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

const seasonValue = (season: string | null): string => season ?? NO_SEASON;

/** The list's lines as the tariff's rows: a price for each step written, and the weekend's. */
const priceRows = (
  lines: readonly PriceLine[],
  nameOf: (line: PriceLine) => string
): RuleRowInput[] =>
  lines.flatMap((line) => {
    const when = { class: line.classId, season: seasonValue(line.season) };
    const name = nameOf(line);
    const first = DAY_TIERS[0];
    return [
      ...DAY_TIERS.flatMap((tier, index): RuleRowInput[] => {
        const amount = line.prices[index] ?? null;
        return amount === null
          ? []
          : [
              {
                role: "base",
                label: `${name}, ${tier.label}`,
                when,
                tier: {
                  dimension: "days",
                  above: (tier.from - 1) * QTY,
                  upTo: tier.to === null ? null : tier.to * QTY,
                  mode: "bracket",
                },
                calc: "fixed",
                amount,
              },
            ];
      }),
      ...(line.weekend === null
        ? []
        : [
            {
              role: "addon",
              label: `${name}, hafta sonu farkı`,
              when: { ...when, day_type: "weekend" },
              tier: {
                dimension: "days",
                above: 0,
                upTo: first.to * QTY,
                mode: "bracket",
              },
              calc: "fixed",
              amount: line.weekend,
            } as const,
          ]),
    ];
  });

/** The tariff's rows read back as the list's lines, in the order written. */
const priceLines = (
  rows: readonly Pick<RuleRow, "role" | "when" | "tier" | "amount">[]
): PriceLine[] => {
  const lines = new Map<
    string,
    {
      classId: string;
      season: string | null;
      prices: (number | null)[];
      weekend: number | null;
    }
  >();
  for (const row of rows) {
    const [classId] = row.when["class"] as readonly [string];
    const [season] = row.when["season"] as readonly [string];
    const key = `${classId}~${season}`;
    const line = lines.get(key) ?? {
      classId,
      season: season === NO_SEASON ? null : season,
      prices: DAY_TIERS.map(() => null),
      weekend: null,
    };
    lines.set(key, line);
    if (row.role === "addon") line.weekend = row.amount;
    else
      line.prices[
        DAY_TIERS.findIndex(({ from }) => (from - 1) * QTY === row.tier?.above)
      ] = row.amount;
  }
  return [...lines.values()];
};

/** What keeps the list from being saved, on the line's field (`lines.2.season`). */
const priceIssues = (lines: readonly PriceLine[]): FieldIssue[] => {
  const seen = new Set<string>();
  return lines.flatMap((line, index): FieldIssue[] => {
    const key = `${line.classId}~${seasonValue(line.season)}`;
    const isTwice = seen.has(key);
    seen.add(key);
    if (isTwice)
      return [
        {
          field: `lines.${index}.season`,
          message: "Bu sınıfın bu sezonu iki kez yazılmış.",
        },
      ];
    return line.prices.every((price) => price === null)
      ? [
          {
            field: `lines.${index}.${DAY_TIERS[0].field}`,
            message: "En az bir fiyat yazın.",
          },
        ]
      : [];
  });
};

export type { PriceLine };
export {
  DAY_TIERS,
  isWeekend,
  NO_SEASON,
  PRICE_DIMENSIONS,
  priceIssues,
  priceLines,
  priceRows,
  seasonValue,
  TARIFF_CODE,
  tierOf,
};
