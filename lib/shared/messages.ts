import type { JsonValue } from "@handijitcom/data";

import { DEFAULT_GRACE_MINUTES } from "./rules/rental-days";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  /** The module whose records it is written for: a program without it has no such text. */
  readonly module: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has whom it is written to ({kiracı} in a rental program,
 * {müşteri} in a gallery's), {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([
  {
    kind: "reservation",
    module: "rental",
    label: "Rezervasyon teyidi",
    setting: "messaging.text.reservation",
    marks: ["araç", "alış", "dönüş", "yer"],
  },
  {
    kind: "returnReminder",
    module: "rental",
    label: "İade hatırlatması",
    setting: "messaging.text.returnReminder",
    marks: ["plaka", "dönüş", "yer"],
  },
  {
    kind: "charge",
    module: "charges",
    label: "Ceza ve geçiş bildirimi",
    setting: "messaging.text.charge",
    marks: ["plaka", "tür", "tarih", "tutar"],
  },
  {
    kind: "wantedMatch",
    module: "wanted",
    label: "Eşleşen araç",
    setting: "messaging.text.wantedMatch",
    marks: ["araç", "yıl", "km", "fiyat"],
  },
]);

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

/** What is looked over with the renter at the handover, until the user changes the list. */
const CHECKLIST = Object.freeze([
  "Ruhsat ve sigorta belgesi",
  "Yedek lastik, kriko ve bijon anahtarı",
  "Üçgen reflektör ve ilk yardım çantası",
  "Yangın söndürücü",
  "Çekme halatı",
]);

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
  /** What a rental's contract says of the company (Kiralama Yön. md. 10/3-a). */
  "company.mersisNo": "",
  "company.roadsidePhone": "",
  "vehicles.docWarnDays": 30,
  "rental.graceMinutes": DEFAULT_GRACE_MINUTES,
  /** The minutes a vehicle is made ready in after a rental. */
  "rental.prepMinutes": 60,
  "rental.dailyKmLimit": 300,
  /** What a missing eighth of the tank is counted with: its litres and a litre's price. */
  "rental.tankLitres": 50,
  "rental.fuelPrice": 0,
  "rental.checklist": CHECKLIST,
  "messaging.text.reservation":
    "Sayın {kiracı}, {araç} için rezervasyonunuz alındı. Alış: {alış}, dönüş: {dönüş}, yer: {yer}. {firma} · {telefon}",
  "messaging.text.returnReminder":
    "Sayın {kiracı}, {plaka} plakalı aracın iadesi: {dönüş}, yer: {yer}. {firma} · {telefon}",
  "messaging.text.charge":
    "Sayın {kiracı}, kiraladığınız {plaka} plakalı araçla {tarih} tarihli {tür} tutarı {tutar}'dir. {firma} · {telefon}",
  "messaging.text.wantedMatch":
    "Sayın {müşteri}, aradığınız araca uygun bir araç geldi: {araç}, {yıl} model, {km}, {fiyat}. {firma} · {telefon}",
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
