import { PRODUCT_FIELDS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";

import { DAY_TIERS } from "../rules/price-grid";
import { GEARS } from "./vehicles";

/** What an extra is charged by: each day of the rental, or the rental once. */
const EXTRA_PER = Object.freeze([
  { value: "day", label: "Gün başına" },
  { value: "rental", label: "Kiralama başına" },
] as const);

/** Araç sınıfı (`rates.vehicleClass`): what a renter books, and what it asks of the driver. */
const VEHICLE_CLASS = defineRecord({
  id: "vehicle_class",
  module: "rates",
  class: "main",
  channel: "rates.vehicle-class",
  terms: { one: "vehicleClass", many: "vehicleClass.plural" },
  fields: {
    code: { kind: "text", label: "Kod", required: true, maxLength: 20 },
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    min_driver_age: {
      kind: "integer",
      label: "En düşük sürücü yaşı",
      required: true,
      default: 21,
      min: 18,
      max: 99,
    },
    min_licence_years: {
      kind: "integer",
      label: "En az ehliyet yılı",
      required: true,
      default: 1,
      min: 0,
      max: 60,
    },
    transmission: { kind: "choice", label: "Vites", options: GEARS },
    deposit_amount: {
      kind: "number",
      label: "Depozito",
      scale: "kurus",
      min: 0,
    },
    daily_km_limit: {
      kind: "integer",
      label: "Günlük km sınırı",
      min: 0,
      max: 5_000,
      help: "Boş bırakılırsa Kiralamalar › Kurallar'daki sınır geçerlidir.",
    },
    extra_km_price: {
      kind: "number",
      label: "Aşan her km için",
      scale: "price4",
      min: 0,
      help: "Boş bırakılırsa aşan km için para istenmez; sözleşmede böyle yazar.",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    vehicle_count: { kind: "integer", label: "Araç", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "min_driver_age", sortable: false, priority: 1 },
      { field: "deposit_amount", sortable: false, priority: 2 },
      { field: "vehicle_count", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "name",
      "min_driver_age",
      "min_licence_years",
      "transmission",
      "deposit_amount",
      "daily_km_limit",
      "extra_km_price",
    ],
  },
  print: false,
});

/** Ek kalem (`rates.extra`): domain-product's service card, charged by the day or by the rental. */
const EXTRA = defineRecord({
  id: "rental_extra_item",
  module: "rates",
  class: "main",
  channel: "rates.extra",
  terms: { one: "extra", many: "extra.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Fiyat (KDV dahil)",
      required: true,
    },
    per: {
      kind: "choice",
      label: "Birim",
      required: true,
      default: "day",
      options: EXTRA_PER,
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "per", sortable: false },
      { field: "sale_price" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: { columns: ["name", "per", "sale_price", "vat_rate"] },
  print: false,
});

const dayPrice = (label: string) =>
  ({ kind: "number", label, scale: "kurus", min: 0 }) as const;

/**
 * Fiyat satırı (`rates.price`): one class in one season of the price list, a day's price in each
 * step of length. The screen edits the whole list (`rates.tariff.save`); this record is its Excel
 * file, read from the list in force or the draft and written into the draft.
 */
const PRICE = defineRecord({
  id: "rental_price",
  module: "rates",
  class: "main",
  channel: "rates.price",
  terms: { one: "price", many: "price.plural" },
  fields: {
    label: { kind: "text", label: "Satır", readOnly: true, search: true },
    vehicle_class: {
      kind: "ref",
      label: { term: "vehicleClass" },
      record: "vehicle_class",
      display: "name",
      table: "trip_vehicle_class",
      required: true,
    },
    season: {
      kind: "text",
      label: "Sezon",
      maxLength: 60,
      help: "Boş satır, sezon dışındaki günlerin fiyatıdır.",
    },
    ...(Object.fromEntries(
      DAY_TIERS.map(({ field, label }) => [field, dayPrice(label)])
    ) as Record<
      (typeof DAY_TIERS)[number]["field"],
      ReturnType<typeof dayPrice>
    >),
    weekend: dayPrice("Hafta sonu farkı"),
  },
  title: "label",
  list: {
    columns: [
      { field: "vehicle_class", sortable: false },
      { field: "season", sortable: false },
      ...DAY_TIERS.map(({ field }) => ({ field, sortable: false })),
      { field: "weekend", sortable: false },
    ],
    defaultSort: { field: "label", direction: "asc" },
  },
  import: {
    headers: {
      vehicle_class: ["sınıf", "araç sınıfı"],
      season: ["dönem"],
      weekend: ["hafta sonu"],
    },
  },
  export: {
    columns: [
      "vehicle_class",
      "season",
      ...DAY_TIERS.map(({ field }) => field),
      "weekend",
    ],
  },
  print: false,
});

export { EXTRA, EXTRA_PER, PRICE, VEHICLE_CLASS };
