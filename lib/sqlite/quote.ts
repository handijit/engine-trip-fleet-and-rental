import type { SeasonRange } from "@handijitcom/domain-pricing";
import { isNoPrice, LIMITS, seasonOn } from "@handijitcom/domain-pricing";
import type { RuleRow } from "@handijitcom/domain-pricing";
import {
  chargedDays,
  EXTRA,
  isWeekend,
  NO_SEASON,
  rentalDays,
  seasonValue,
  TARIFF_CODE,
  tierOf,
  tripError,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { Season } from "@handijitcom/engine-trip-fleet-and-rental";

import type { TripWorld } from "./world";

/** What a rental's price is asked with. */
type QuoteRequest = {
  readonly vehicleClass: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly extras: readonly { readonly extra: string; readonly qty: number }[];
};

/** One day of the price: its season, whether it is a weekend, what it costs in kuruş. */
type QuoteDay = {
  readonly on: string;
  readonly season: string | null;
  readonly isWeekend: boolean;
  readonly base: number;
  readonly weekend: number;
  readonly amount: number;
};

type QuoteExtra = {
  readonly extra: string;
  readonly name: string;
  readonly per: "day" | "rental";
  readonly qty: number;
  readonly unitPrice: number;
  readonly amount: number;
  /** Its card's or the company's when it was priced, for the invoice. */
  readonly vatRate: number;
};

/** A rental's price as its record keeps it: a later price list never changes it. */
type RentalQuote = {
  readonly days: number;
  readonly tier: string;
  readonly breakdown: readonly QuoteDay[];
  readonly rental: number;
  readonly extras: readonly QuoteExtra[];
  readonly total: number;
};

const QTY = 10_000;
/** A unit price's ten-thousandths over kuruş. */
const PER_KURUS = 100;

/** The user's seasons as the pricing package reads them. */
const seasonRanges = (seasons: readonly Season[]): SeasonRange[] =>
  seasons.map(({ code, from, to }) => ({ season: code, from, to }));

/** The extras of a rental at their prices now, those by the day for all its days. */
const quoteExtras = (
  world: Pick<TripWorld, "record" | "vatRate">,
  extras: QuoteRequest["extras"],
  days: number
): QuoteExtra[] =>
  extras.map(({ extra, qty }) => {
    const card = world.record(EXTRA.id).get(extra);
    if (card === null) throw tripError("NOT_FOUND", "Ek kalem bulunamadı.");
    const per = card["per"] as "day" | "rental";
    const unitPrice = card["sale_price"] as number;
    return {
      extra,
      name: card["name"] as string,
      per,
      qty,
      unitPrice,
      amount: Math.round(
        (unitPrice * qty * (per === "day" ? days : 1)) / PER_KURUS
      ),
      vatRate: (card["vat_rate"] as number | null) ?? world.vatRate(),
    };
  });

/**
 * What a rental costs (engine document section 5.2, `rates.quote`): the days by the grace, the
 * step of length by all of them, each day by its own season, and the extras.
 */
const quoteRental = (
  world: TripWorld,
  { vehicleClass, startsAt, endsAt, extras }: QuoteRequest
): RentalQuote => {
  const { services, setting } = world;
  if (endsAt <= startsAt)
    throw tripError("INVALID", "Dönüş alıştan sonra olmalı.", "endsAt");
  const seasons = setting<readonly Season[]>("rates.seasons");
  const ranges = seasonRanges(seasons);
  const nameOf = new Map(seasons.map(({ code, name }) => [code, name]));
  const days = rentalDays(startsAt, endsAt, setting("rental.graceMinutes"));
  // A year half typed ("0002") is thousands of years long: refused before its days are counted.
  if (days > LIMITS.days)
    throw tripError(
      "INVALID",
      "Fiyat en çok 1.000 gün için hesaplanır; alış ve dönüşü kontrol edin.",
      "endsAt"
    );

  /** A day's season when the list of that day has a price for it; else the general price. */
  const seasonFor = (on: string): string => {
    const season = seasonOn(ranges, on);
    const rows: readonly RuleRow[] =
      services.pricing.resolve({ code: TARIFF_CODE, on })?.revision.rows ?? [];
    return seasonValue(
      season !== null &&
        rows.some(
          ({ when }) =>
            when["class"]?.[0] === vehicleClass &&
            when["season"]?.[0] === season
        )
        ? season
        : null
    );
  };
  const asked = chargedDays(startsAt, days).map((on) => ({
    on,
    values: {
      class: vehicleClass,
      season: seasonFor(on),
      day_type: isWeekend(on) ? "weekend" : "weekday",
      days: days * QTY,
    },
  }));
  const priced = (() => {
    try {
      return services.pricing.quoteDays({ code: TARIFF_CODE, days: asked });
    } catch (error) {
      if (!isNoPrice(error)) throw error;
      throw tripError(
        "INVALID",
        `Bu sınıfın bu tarihlerdeki ${tierOf(days).label} fiyatı yok; Fiyatlar'dan yazın.`,
        "vehicleClass"
      );
    }
  })();
  const breakdown = priced.days.map((day, index): QuoteDay => {
    const { season, day_type } = (asked[index] as (typeof asked)[number])
      .values;
    return {
      on: day.on,
      season: season === NO_SEASON ? null : (nameOf.get(season) as string),
      isWeekend: day_type === "weekend",
      base: day.baseAmount,
      weekend: day.amount - day.baseAmount,
      amount: day.amount,
    };
  });
  const lines = quoteExtras(world, extras, days);
  return {
    days,
    tier: tierOf(days).label,
    breakdown,
    rental: priced.amount,
    extras: lines,
    total: priced.amount + lines.reduce((sum, { amount }) => sum + amount, 0),
  };
};

export type { QuoteDay, QuoteExtra, QuoteRequest, RentalQuote };
export { quoteExtras, quoteRental, seasonRanges };
