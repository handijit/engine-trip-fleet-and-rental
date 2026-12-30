import type { FieldIssue } from "@handijitcom/data";
import { plateKey } from "@handijitcom/domain-vehicle";
import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";
import { CARD_HEADERS, PAID_FROM, VEHICLE_CARD_FIELDS } from "./vehicles";

const STOCK_STATUSES = Object.freeze([
  { value: "in_stock", label: "Satışta" },
  { value: "reserved", label: "Kaporalı" },
  { value: "sold", label: "Satıldı" },
  { value: "returned_to_owner", label: "Sahibine döndü" },
] as const);

const STOCK_STATUS_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  in_stock: "info",
  reserved: "warning",
  sold: "neutral",
  returned_to_owner: "neutral",
});

const STOCK_OWNERSHIPS = Object.freeze([
  { value: "own", label: "Kendi" },
  { value: "partnership", label: "Ortaklı" },
  { value: "consignment", label: "Konsinye" },
] as const);

const PURCHASE_DOCUMENTS = Object.freeze([
  { value: "notary", label: "Noter satışı" },
  { value: "invoice", label: "Fatura" },
  { value: "dealer_margin", label: "Galeriden özel matrahlı fatura" },
  { value: "tradein", label: "Takas" },
] as const);

const INTEREST_SOURCES = Object.freeze([
  { value: "listing", label: "İlan" },
  { value: "phone", label: "Telefon" },
  { value: "walk_in", label: "Galeriye geldi" },
  { value: "referral", label: "Tavsiye" },
  { value: "other", label: "Diğer" },
] as const);

/** The expert report's name in a vehicle's file: some vehicles need none (Ticaret Yön. md. 16). */
const REPORT = "Ekspertiz raporu";
/** What a report in the file may still lack before the notary (Ticaret Yön. md. 16). */
const REPORT_DATE = "Ekspertiz raporunun tarihi";
const FRESH_REPORT =
  "Noter gününden önceki 10 gün içinde alınmış ekspertiz raporu";

/** The papers of a vehicle's file; the required ones are asked for until they are there. */
const DOCUMENT_CATEGORIES = Object.freeze([
  { value: "Ruhsat", isRequired: true },
  { value: REPORT, isRequired: true },
  { value: "Fotoğraf", isRequired: true },
  { value: "Noter satış sözleşmesi", isRequired: false },
  { value: "Hasar fotoğrafı", isRequired: false },
  { value: "Diğer", isRequired: false },
] as const);

const customer = (label: string) =>
  ({
    kind: "ref",
    label,
    record: "customer",
    display: "name",
    table: "party_account",
  }) as const;
const money = (label: string, readOnly = false) =>
  ({
    kind: "number",
    label,
    scale: "kurus",
    ...(readOnly ? { readOnly } : { min: 0 }),
  }) as const;

type ShareRow = { readonly partner: string; readonly share: number };
type StockRow = Readonly<Record<string, unknown>>;

const WHOLE = 10_000;

/** What each kind of ownership must say (engine document section 3.1, `trip_stock_vehicle`). */
const stockIssues = (row: StockRow): FieldIssue[] => {
  const issues: FieldIssue[] = [];
  const need = (field: string, message: string): void => {
    if (row[field] === null || row[field] === undefined)
      issues.push({ field, message });
  };
  const shares = row["shares"] as readonly ShareRow[];
  if (row["ownership"] === "consignment") {
    need("consignor", "Aracın sahibini seçin.");
    need("consignor_price", "Sahibine ödenecek tutarı yazın.");
  } else {
    need("purchase_price", "Alış fiyatını yazın.");
    if ((row["paid_from"] ?? null) !== null)
      need("seller", "Ödemeyi yazmak için satanı seçin.");
  }
  if (row["ownership"] === "partnership") {
    if (shares.length === 0)
      issues.push({ field: "shares", message: "En az bir ortak yazın." });
    if (shares.reduce((sum, { share }) => sum + share, 0) >= WHOLE)
      issues.push({
        field: "shares",
        message:
          "Ortakların payı toplamda %100'ün altında olmalı; kalanı sizindir.",
      });
    if (new Set(shares.map(({ partner }) => partner)).size < shares.length)
      issues.push({ field: "shares", message: "Bir ortak iki kez yazılmış." });
  }
  if (
    typeof row["list_price"] === "number" &&
    typeof row["min_price"] === "number" &&
    row["min_price"] > row["list_price"]
  )
    issues.push({
      field: "min_price",
      message: "En düşük fiyat liste fiyatını geçemez.",
    });
  return issues;
};

/** Stok araç (`stock.vehicle`): a vehicle for sale, with what it cost and what it must say. */
const STOCK_VEHICLE = defineRecord({
  id: "stock_vehicle",
  module: "stock",
  class: "main",
  channel: "stock.vehicle",
  terms: { one: "stockVehicle", many: "stockVehicle.plural" },
  fields: {
    ...VEHICLE_CARD_FIELDS,
    ownership: {
      kind: "choice",
      label: "Sahiplik",
      required: true,
      default: "own",
      options: STOCK_OWNERSHIPS,
    },
    acquired_on: { kind: "date", label: "Alış günü", required: true },
    purchase_price: money("Alış fiyatı"),
    seller: {
      ...customer("Satan"),
      help: "Seçilirse alış fiyatı satanın hesabına borcumuz olarak yazılır.",
    },
    paid_from: {
      kind: "choice",
      label: "Ödeme",
      options: PAID_FROM,
      help: "Şimdi ödediyseniz seçin. Boşsa satana borcumuz olarak durur.",
    },
    purchase_document: {
      kind: "choice",
      label: "Alış belgesi",
      options: PURCHASE_DOCUMENTS,
      help: "Satış faturasının KDV'si buna göre hesaplanır.",
    },
    shares: {
      kind: "rows",
      label: "Ortaklar",
      maxRows: 10,
      columns: {
        partner: { ...customer("Ortak"), required: true },
        share: {
          kind: "number",
          label: "Payı",
          scale: "pct2",
          required: true,
          min: 1,
          max: 9_999,
        },
        invested: money("Koyduğu para"),
      },
    },
    consignor: customer("Aracın sahibi"),
    consignor_price: money("Sahibine ödenecek"),
    consigned_until: { kind: "date", label: "Bizde kalacağı son gün" },
    registration_no: {
      kind: "text",
      label: "Tescil belgesi no",
      maxLength: 30,
    },
    owner_statement: {
      kind: "text",
      label: "Sahibinin bildirdiği arıza, hasar ve donanım",
      multiline: true,
      maxLength: 500,
    },
    list_price: money("Liste fiyatı"),
    min_price: money("En düşük fiyat"),
    location: {
      kind: "text",
      label: "Sergi yeri",
      maxLength: 60,
      search: true,
    },
    vehicle_kind: {
      kind: "text",
      label: "Cinsi",
      maxLength: 60,
      default: "Otomobil",
      help: "Ruhsatta yazdığı gibi.",
    },
    trim_level: { kind: "text", label: "Tipi", maxLength: 60 },
    equipment: {
      kind: "text",
      label: "Donanım",
      multiline: true,
      maxLength: 500,
    },
    damage_record: {
      kind: "text",
      label: "Hasar kaydı",
      maxLength: 200,
      help: "Tanıtım kartına basılır.",
    },
    restriction: {
      kind: "text",
      label: "Rehin, haciz ve benzeri kısıtlama",
      maxLength: 200,
    },
    warranty_left: { kind: "text", label: "Kalan garanti", maxLength: 100 },
    listing_no: { kind: "text", label: "İlan no", maxLength: 40, search: true },
    listing_text: {
      kind: "text",
      label: "İlan metni",
      multiline: true,
      maxLength: 4000,
    },
    photo_folder: { kind: "text", label: "Fotoğraf klasörü", readOnly: true },
    appraisal: {
      kind: "ref",
      label: "Değerlendirme",
      record: "appraisal",
      display: "code",
    },
    title: { kind: "text", label: "Araç", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: STOCK_STATUSES,
    },
    cost: money("Maliyet", true),
    stock_days: { kind: "integer", label: "Stok günü", readOnly: true },
    is_aging: {
      kind: "boolean",
      label: "Stok günü eşiği aşan",
      readOnly: true,
    },
    is_file_missing: {
      kind: "boolean",
      label: "Belgesi eksik",
      readOnly: true,
    },
  },
  title: "plate",
  rules: stockIssues,
  list: {
    columns: [
      { field: "plate" },
      { field: "title" },
      { field: "list_price" },
      { field: "cost", sortable: false },
      { field: "status" },
      { field: "stock_days" },
      { field: "km", sortable: false },
      { field: "ownership", sortable: false },
      { field: "acquired_on", sortable: false },
      { field: "color", sortable: false },
      { field: "location", sortable: false },
    ],
    defaultSort: { field: "stock_days", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      {
        id: "ownership",
        label: "Sahiplik",
        field: "ownership",
        kind: "choice",
      },
      {
        id: "aging",
        label: "Stok günü eşiği aşan",
        field: "is_aging",
        kind: "boolean",
      },
      {
        id: "file-missing",
        label: "Belgesi eksik",
        field: "is_file_missing",
        kind: "boolean",
      },
    ],
  },
  import: {
    key: "plate",
    fold: { plate: plateKey },
    headers: {
      ...CARD_HEADERS,
      acquired_on: ["alış tarihi"],
      purchase_price: ["alış", "alış bedeli"],
      list_price: ["fiyat", "satış fiyatı", "ilan fiyatı"],
      location: ["yer", "konum"],
    },
  },
  export: {
    columns: [
      "plate",
      "make",
      "model",
      "trim_level",
      "model_year",
      "vin",
      "color",
      "fuel",
      "transmission",
      "km",
      "ownership",
      "acquired_on",
      "purchase_price",
      "cost",
      "list_price",
      "min_price",
      "stock_days",
      "status",
      "location",
      "listing_no",
    ],
  },
  print: false,
});

export {
  DOCUMENT_CATEGORIES,
  INTEREST_SOURCES,
  PURCHASE_DOCUMENTS,
  FRESH_REPORT,
  REPORT,
  REPORT_DATE,
  STOCK_OWNERSHIPS,
  STOCK_STATUS_TONES,
  STOCK_STATUSES,
  STOCK_VEHICLE,
};
export type { ShareRow };
