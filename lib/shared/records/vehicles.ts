import { plateKey } from "@handijitcom/domain-vehicle";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

const FUELS = Object.freeze([
  { value: "petrol", label: "Benzin" },
  { value: "diesel", label: "Dizel" },
  { value: "lpg", label: "Benzin ve LPG" },
  { value: "hybrid", label: "Hibrit" },
  { value: "electric", label: "Elektrik" },
] as const);

const GEARS = Object.freeze([
  { value: "manual", label: "Manuel" },
  { value: "automatic", label: "Otomatik" },
] as const);

const BODIES = Object.freeze([
  { value: "sedan", label: "Sedan" },
  { value: "hatchback", label: "Hatchback" },
  { value: "suv", label: "SUV" },
  { value: "van", label: "Panelvan ya da minibüs" },
  { value: "pickup", label: "Kamyonet" },
] as const);

/** The states a user gives a vehicle; one rented out is read from its rental. */
const VEHICLE_STATUSES = Object.freeze([
  { value: "available", label: "Müsait" },
  { value: "maintenance", label: "Bakımda" },
  { value: "damaged", label: "Hasarlı" },
  { value: "out_of_service", label: "Hizmet dışı" },
  { value: "sold", label: "Satıldı" },
] as const);

/** The states a list shows: the user's own, and what the rentals say. */
const VEHICLE_STATES = Object.freeze([
  { value: "available", label: "Müsait" },
  { value: "rented", label: "Kirada" },
  { value: "reserved", label: "Rezerve" },
  { value: "maintenance", label: "Bakımda" },
  { value: "damaged", label: "Hasarlı" },
  { value: "out_of_service", label: "Hizmet dışı" },
  { value: "sold", label: "Satıldı" },
] as const);

const VEHICLE_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  available: "success",
  rented: "info",
  reserved: "warning",
  maintenance: "warning",
  damaged: "danger",
  out_of_service: "neutral",
  sold: "neutral",
});

const VEHICLE_OWNERSHIPS = Object.freeze([
  { value: "owned", label: "Kendi aracımız" },
  { value: "leased", label: "Kiralık" },
  { value: "partner", label: "İş ortağının" },
] as const);

const EXPENSE_KINDS = Object.freeze([
  { value: "maintenance", label: "Bakım" },
  { value: "repair", label: "Onarım" },
  { value: "tyre", label: "Lastik" },
  { value: "inspection", label: "Muayene" },
  { value: "insurance", label: "Sigorta ve kasko" },
  { value: "tax", label: "Vergi" },
  { value: "paint", label: "Boya" },
  { value: "expertise", label: "Ekspertiz" },
  { value: "cleaning", label: "Temizlik" },
  { value: "notary", label: "Noter" },
  { value: "listing", label: "İlan" },
  { value: "fuel", label: "Yakıt" },
  { value: "other", label: "Diğer" },
] as const);

/** What every vehicle's card has, a rental's and a stock vehicle's: the plate and the registry. */
const VEHICLE_CARD_FIELDS = {
  plate: {
    kind: "text",
    label: "Plaka",
    required: true,
    maxLength: 15,
    search: true,
  },
  is_foreign_plate: {
    kind: "boolean",
    label: "Yabancı ya da özel plaka",
    default: false,
    help: "İşaretlenirse plaka Türkiye kalıbına göre denetlenmez.",
  },
  make: {
    kind: "text",
    label: "Marka",
    required: true,
    maxLength: 60,
    search: true,
  },
  model: {
    kind: "text",
    label: "Model",
    required: true,
    maxLength: 60,
    search: true,
  },
  model_year: {
    kind: "integer",
    label: "Model yılı",
    min: 1900,
    max: 2100,
    grouping: false,
  },
  vin: {
    kind: "text",
    label: "Şasi no",
    maxLength: 20,
    search: true,
    help: "Ruhsattaki 17 hane.",
  },
  color: { kind: "text", label: "Renk", maxLength: 40 },
  body: {
    kind: "choice",
    label: "Kasa tipi",
    options: BODIES,
    help: "Hasar krokisi buna göre çizilir.",
  },
  fuel: { kind: "choice", label: "Yakıt", options: FUELS },
  transmission: { kind: "choice", label: "Vites", options: GEARS },
  inspection_on: { kind: "date", label: "Muayene bitişi" },
  insurance_on: { kind: "date", label: "Trafik sigortası bitişi" },
  casco_on: { kind: "date", label: "Kasko bitişi" },
  km: {
    kind: "integer",
    label: "Km",
    min: 0,
    max: 5_000_000,
  },
} as const satisfies FieldMap;

const VEHICLE_REF = {
  kind: "ref",
  label: { term: "vehicle" },
  record: "vehicle",
  display: "plate",
  table: "trip_vehicle",
} as const;

const CARD_HEADERS = {
  plate: ["plaka no", "araç plakası"],
  model_year: ["yıl", "model yili"],
  vin: ["şasi", "şase no", "şase", "vin"],
  inspection_on: ["muayene", "muayene tarihi"],
  insurance_on: ["sigorta", "trafik sigortası", "sigorta bitişi"],
  casco_on: ["kasko"],
  km: ["kilometre"],
} as const;

/** Araç (`vehicles.vehicle`): the registry's object, domain-vehicle's card and `trip_vehicle`. */
const VEHICLE = defineRecord({
  id: "vehicle",
  module: "vehicles",
  class: "main",
  channel: "vehicles.vehicle",
  terms: { one: "vehicle", many: "vehicle.plural" },
  fields: {
    ...VEHICLE_CARD_FIELDS,
    vehicle_class: {
      kind: "ref",
      label: { term: "vehicleClass" },
      record: "vehicle_class",
      display: "name",
      table: "trip_vehicle_class",
    },
    ownership: {
      kind: "choice",
      label: "Sahiplik",
      readOnly: true,
      options: VEHICLE_OWNERSHIPS,
    },
    status: {
      kind: "choice",
      label: "Durum",
      required: true,
      default: "available",
      options: VEHICLE_STATUSES,
    },
    hgs_tag_no: {
      kind: "text",
      label: "HGS etiket no",
      maxLength: 30,
      search: true,
    },
    title: { kind: "text", label: "Araç", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: VEHICLE_STATES,
    },
    status_note: { kind: "text", label: "Durum notu", readOnly: true },
    status_until: { kind: "wall-time", label: "Dönüşü", readOnly: true },
    renter_name: { kind: "text", label: "Kiracı", readOnly: true },
    back_at: { kind: "wall-time", label: "Dönüş", readOnly: true },
    next_document_on: {
      kind: "date",
      label: "En yakın evrak bitişi",
      readOnly: true,
    },
    is_document_due: {
      kind: "boolean",
      label: "Evrakı yaklaşan",
      readOnly: true,
    },
  },
  title: "plate",
  list: {
    columns: [
      { field: "plate" },
      { field: "title" },
      { field: "vehicle_class", sortable: false },
      { field: "state" },
      { field: "renter_name", sortable: false },
      { field: "back_at", sortable: false },
      { field: "km", sortable: false },
      { field: "next_document_on" },
      { field: "fuel", sortable: false },
      { field: "transmission", sortable: false },
      { field: "color", sortable: false },
    ],
    defaultSort: { field: "plate", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "vehicle-class",
        label: { term: "vehicleClass" },
        field: "vehicle_class",
        kind: "ref",
      },
      {
        id: "document-due",
        label: "Evrakı yaklaşan",
        field: "is_document_due",
        kind: "boolean",
      },
    ],
  },
  import: {
    key: "plate",
    fold: { plate: plateKey },
    headers: {
      ...CARD_HEADERS,
      vehicle_class: ["sınıf", "grup", "araç grubu"],
      hgs_tag_no: ["hgs", "hgs no"],
    },
  },
  export: {
    columns: [
      "plate",
      "make",
      "model",
      "model_year",
      "vin",
      "color",
      "fuel",
      "transmission",
      "vehicle_class",
      "state",
      "renter_name",
      "back_at",
      "km",
      "inspection_on",
      "insurance_on",
      "casco_on",
      "hgs_tag_no",
    ],
  },
  print: false,
});

/** Where an expense paid at once comes out of. */
const PAID_FROM = Object.freeze([
  { value: "cash", label: "Kasadan nakit" },
  { value: "wire_transfer", label: "Bankadan (havale, banka kartı)" },
] as const);

/**
 * Masraf (`vehicles.expense`): a ledger row. One is added and taken back by a row of its own
 * (`vehicles.expense.reverse`), never changed.
 */
const EXPENSE = defineRecord({
  id: "vehicle_expense",
  module: "vehicles",
  class: "main",
  channel: "vehicles.expense",
  terms: { one: "expense", many: "expense.plural" },
  fields: {
    vehicle: { ...VEHICLE_REF, required: true },
    expense_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      options: EXPENSE_KINDS,
    },
    spent_on: { kind: "date", label: "Gün", required: true },
    amount: {
      kind: "number",
      label: "Tutar (KDV hariç)",
      scale: "kurus",
      required: true,
      min: 1,
    },
    vat_amount: { kind: "number", label: "KDV", scale: "kurus", min: 0 },
    supplier: {
      kind: "ref",
      label: "Tedarikçi",
      record: "customer",
      display: "name",
      table: "party_account",
      help: "Sonra ödenecek tutar tedarikçinin hesabına borcumuz olarak yazılır.",
    },
    paid_from: {
      kind: "choice",
      label: "Ödeme",
      options: PAID_FROM,
      help: "Boş bırakılırsa sonra ödenir; tedarikçi seçiliyse hesabına yazılır.",
    },
    km: { kind: "integer", label: "Km", min: 0, max: 5_000_000 },
    note: {
      kind: "text",
      label: "Not",
      multiline: true,
      maxLength: 500,
      search: true,
    },
    total: {
      kind: "number",
      label: "Toplam",
      scale: "kurus",
      readOnly: true,
    },
    is_reversed: { kind: "boolean", label: "Geri alındı", readOnly: true },
    title: { kind: "text", label: "Masraf", readOnly: true },
  },
  title: "title",
  list: {
    columns: [
      { field: "spent_on" },
      { field: "vehicle", sortable: false },
      { field: "expense_kind", sortable: false },
      { field: "supplier", sortable: false, priority: 2 },
      { field: "note", sortable: false, priority: 1 },
      { field: "total" },
    ],
    defaultSort: { field: "spent_on", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "expense_kind", kind: "choice" },
      {
        id: "vehicle",
        label: { term: "vehicle" },
        field: "vehicle",
        kind: "ref",
      },
      { id: "period", label: "Dönem", field: "spent_on", kind: "date-range" },
    ],
  },
  import: {
    headers: {
      vehicle: ["plaka", "araç"],
      expense_kind: ["masraf türü", "tür"],
      spent_on: ["tarih", "gün"],
      amount: ["tutar", "masraf"],
      note: ["açıklama"],
    },
  },
  export: {
    columns: [
      "spent_on",
      "vehicle",
      "expense_kind",
      "amount",
      "vat_amount",
      "supplier",
      "km",
      "note",
    ],
  },
  print: false,
});

export {
  BODIES,
  CARD_HEADERS,
  EXPENSE,
  EXPENSE_KINDS,
  FUELS,
  GEARS,
  PAID_FROM,
  VEHICLE,
  VEHICLE_CARD_FIELDS,
  VEHICLE_STATE_TONES,
  VEHICLE_STATES,
  VEHICLE_STATUSES,
};
