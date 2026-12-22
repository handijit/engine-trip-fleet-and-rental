import type { JsonValue } from "@handijitcom/data";

import { DEFAULT_GRACE_MINUTES } from "./rules/rental-days";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}. The rental's and the
 * wanted list's come with their modules.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([]);

/** A season of the price list: a name, and its days every year (`MM-DD`) or once (`YYYY-MM-DD`). */
type Season = {
  readonly code: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
};

/** What the listing's text may name in braces, each filled from the stock vehicle. */
const LISTING_MARKS = Object.freeze([
  "marka",
  "model",
  "tip",
  "yıl",
  "km",
  "yakıt",
  "vites",
  "renk",
  "donanım",
  "boya",
  "hasar",
  "fiyat",
  "firma",
  "telefon",
] as const);

const LISTING_TEXT = [
  "{yıl} {marka} {model} {tip}",
  "Km: {km} · Yakıt: {yakıt} · Vites: {vites} · Renk: {renk}",
  "Boyalı ve değişen: {boya}",
  "Hasar kaydı: {hasar}",
  "Donanım: {donanım}",
  "Fiyat: {fiyat}",
  "{firma} · {telefon}",
].join("\n");

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS = Object.freeze({
  /** Yetki belgesi no: printed where the regulations ask for it. */
  "company.licenceNo": "",
  "vehicles.docWarnDays": 30,
  "rental.graceMinutes": DEFAULT_GRACE_MINUTES,
  /** The minutes a vehicle is made ready in after a rental. */
  "rental.prepMinutes": 60,
  "rental.dailyKmLimit": 300,
  "upkeep.intervalMonths": 12,
  "upkeep.intervalKm": 15_000,
  "rates.seasons": [],
  "stock.agingDays": 60,
  "stock.listingText": LISTING_TEXT,
  /** The gallery's own account, whose share of a partnership is what the partners leave. */
  "stock.ownAccount": "",
} as const satisfies Readonly<Record<string, JsonValue>>);

type SettingKey = keyof typeof SETTING_DEFAULTS;

export type { MessageText, Season, SettingKey };
export { LISTING_MARKS, MESSAGE_TEXTS, SETTING_DEFAULTS };
