import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

const RESERVATION_STATUSES = Object.freeze([
  { value: "pending", label: "Teyit bekliyor" },
  { value: "confirmed", label: "Kesin" },
  { value: "converted", label: "Sözleşme yapıldı" },
  { value: "cancelled", label: "İptal" },
  { value: "no_show", label: "Gelmedi" },
] as const);

const RESERVATION_STATUS_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  pending: "warning",
  confirmed: "warning",
  converted: "success",
  cancelled: "neutral",
  no_show: "danger",
});

const CHANNELS = Object.freeze([
  { value: "phone", label: "Telefon" },
  { value: "office", label: "Ofis" },
  { value: "web", label: "İnternet" },
  { value: "agency", label: "Acente" },
  { value: "other", label: "Diğer" },
] as const);

/** Where a rental stands; `overdue` is read from the clock. */
const CONTRACT_STATES = Object.freeze([
  { value: "draft", label: "Teslim bekliyor" },
  { value: "open", label: "Kirada" },
  { value: "overdue", label: "Dönüşü geçti" },
  { value: "returned", label: "Farklar açık" },
  { value: "settled", label: "Kapanacak" },
  { value: "closed", label: "Kapandı" },
  { value: "cancelled", label: "İptal" },
] as const);

const CONTRACT_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  draft: "warning",
  open: "info",
  overdue: "danger",
  returned: "warning",
  settled: "warning",
  closed: "success",
  cancelled: "neutral",
});

const RENTAL_KINDS = Object.freeze([
  { value: "short", label: "Kısa dönem" },
  { value: "long_term", label: "Uzun dönem (aylık)" },
] as const);

const COVER_KINDS = Object.freeze([
  { value: "kasko", label: "Kasko sigortası" },
  { value: "own_cover", label: "Kiraya verenin güvencesi" },
] as const);

const KM_LIMIT_MODES = Object.freeze([
  { value: "daily", label: "Günlük" },
  { value: "total", label: "Toplam" },
  { value: "unlimited", label: "Sınırsız" },
] as const);

const FUEL_POLICIES = Object.freeze([
  { value: "same_level", label: "Aldığı seviyede" },
  { value: "full_to_full", label: "Dolu al, dolu getir" },
  { value: "prepaid", label: "Yakıt bedele dahil" },
] as const);

const DRIVER_ROLES = Object.freeze([
  { value: "renter", label: "Sürücü" },
  { value: "additional", label: "Ek sürücü" },
] as const);

const NOTICE_KINDS = Object.freeze([
  { value: "start", label: "Teslim bildirimi" },
  { value: "end", label: "İade bildirimi" },
  { value: "change", label: "Araç değişimi bildirimi" },
] as const);

const CUSTOMER_REF = {
  kind: "ref",
  label: { term: "customer" },
  record: "customer",
  display: "name",
  table: "party_account",
} as const;
const CLASS_REF = {
  kind: "ref",
  label: { term: "vehicleClass" },
  record: "vehicle_class",
  display: "name",
} as const;

/** Rezervasyon (`rental.reservation`): a place of a class, or a plate, kept for a renter. */
const RESERVATION = defineRecord({
  id: "reservation",
  module: "rental",
  class: "main",
  channel: "rental.reservation",
  terms: { one: "reservation", many: "reservation.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true, search: true },
    contact_name: {
      kind: "text",
      label: "Ad soyad",
      required: true,
      maxLength: 120,
      search: true,
    },
    phone: { kind: "phone", label: "Telefon", required: true, search: true },
    customer: {
      ...CUSTOMER_REF,
      // Not "Müşteri": a file's column of that name holds the caller's name (`contact_name`).
      label: "Kayıtlı müşteri",
      help: "Boş bırakılırsa ödeme alınırken ya da sözleşme yapılırken kartı açılır.",
    },
    contact_id_no: { kind: "text", label: "Kimlik no", maxLength: 30 },
    contact_email: { kind: "email", label: "E-posta" },
    additional_driver: {
      kind: "text",
      label: "Ek sürücü",
      maxLength: 200,
      help: "Adı, kimlik numarası ve telefonu.",
    },
    vehicle_class: { ...CLASS_REF, required: true },
    vehicle: {
      kind: "ref",
      label: "Plaka",
      record: "vehicle",
      display: "plate",
      help: "Boş kalırsa sınıftan bir yer ayrılır; plaka sonra seçilir.",
    },
    pickup_at: { kind: "wall-time", label: "Alış", required: true },
    return_at: { kind: "wall-time", label: "Dönüş", required: true },
    pickup_place: { kind: "text", label: "Teslim yeri", maxLength: 120 },
    return_place: { kind: "text", label: "İade yeri", maxLength: 120 },
    channel: {
      kind: "choice",
      label: "Nereden geldi",
      required: true,
      default: "phone",
      options: CHANNELS,
    },
    status: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: RESERVATION_STATUSES,
    },
    quoted_total: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      readOnly: true,
    },
    discount_amount: {
      kind: "number",
      label: "İskonto",
      scale: "kurus",
      readOnly: true,
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 500 },
    title: { kind: "text", label: "Ne", readOnly: true },
    vehicle_name: { kind: "text", label: "Araç", readOnly: true },
    vehicle_title: { kind: "text", label: "Marka ve model", readOnly: true },
    paid: { kind: "number", label: "Ödenen", scale: "kurus", readOnly: true },
    left: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    contract: { kind: "text", label: "Sözleşme", readOnly: true },
    cancel_reason: { kind: "text", label: "İptal nedeni", readOnly: true },
    is_open: { kind: "boolean", label: "Bekleyen", readOnly: true },
    is_plate_missing: {
      kind: "boolean",
      label: "Plakası atanmamış",
      readOnly: true,
    },
  },
  title: "title",
  rules: ({ pickup_at: pickup, return_at: back }) =>
    typeof pickup === "string" && typeof back === "string" && back <= pickup
      ? [{ field: "return_at", message: "Dönüş alıştan sonra olmalı." }]
      : [],
  list: {
    columns: [
      { field: "contact_name", sortable: false },
      { field: "vehicle_name", sortable: false },
      { field: "vehicle_title", sortable: false },
      { field: "discount_amount", sortable: false },
      { field: "quoted_total", sortable: false },
      { field: "paid", sortable: false },
      { field: "left", sortable: false },
      { field: "status", sortable: false },
      { field: "pickup_at" },
      { field: "return_at" },
      { field: "phone", sortable: false },
      { field: "pickup_place", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "pickup_at", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "open", label: "Bekleyen", field: "is_open", kind: "boolean" },
      {
        id: "plate-missing",
        label: "Plakası atanmamış",
        field: "is_plate_missing",
        kind: "boolean",
      },
      {
        id: "vehicle-class",
        label: { term: "vehicleClass" },
        field: "vehicle_class",
        kind: "ref",
      },
      {
        id: "customer",
        label: { term: "customer" },
        field: "customer",
        kind: "ref",
      },
    ],
  },
  import: {
    headers: {
      contact_name: ["müşteri", "kiracı", "isim"],
      phone: ["telefon", "cep"],
      channel: ["kanal"],
      vehicle_class: ["sınıf", "araç sınıfı", "segment"],
      pickup_at: ["alış", "alış tarihi", "başlangıç"],
      return_at: ["dönüş", "iade", "bitiş"],
      note: ["not", "açıklama"],
    },
  },
  export: {
    columns: [
      "code",
      "contact_name",
      "phone",
      "vehicle_class",
      "vehicle",
      "pickup_at",
      "return_at",
      "channel",
      "status",
      "discount_amount",
      "quoted_total",
      "paid",
      "left",
      "note",
    ],
  },
  print: false,
});

/** Kiralama (`rental.contract`): written by its own operations, listed as a record. */
const CONTRACT = defineRecord({
  id: "contract",
  module: "rental",
  class: "main",
  channel: "rental.contract",
  terms: { one: "contract", many: "contract.plural" },
  fields: {
    code: { kind: "text", label: "Sözleşme no", readOnly: true, search: true },
    customer: { ...CUSTOMER_REF, readOnly: true },
    party_name: { kind: "text", label: "Kiracı", readOnly: true, search: true },
    vehicle: {
      kind: "ref",
      label: "Araç",
      record: "vehicle",
      display: "plate",
      readOnly: true,
    },
    plate: { kind: "text", label: "Plaka", readOnly: true },
    vehicle_name: { kind: "text", label: "Marka ve model", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    contract_kind: {
      kind: "choice",
      label: "Tür",
      readOnly: true,
      options: RENTAL_KINDS,
    },
    starts_at: { kind: "wall-time", label: "Alış", readOnly: true },
    ends_at: { kind: "wall-time", label: "Dönüş", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: CONTRACT_STATES,
    },
    total: {
      kind: "number",
      label: "Kira bedeli",
      scale: "kurus",
      readOnly: true,
    },
    discount_amount: {
      kind: "number",
      label: "İskonto",
      scale: "kurus",
      readOnly: true,
    },
    billed: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    paid: { kind: "number", label: "Ödenen", scale: "kurus", readOnly: true },
    left: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    returns_today: {
      kind: "boolean",
      label: "Bugün dönecek",
      readOnly: true,
    },
    copy_missing: {
      kind: "boolean",
      label: "Belgesi verilmedi",
      readOnly: true,
    },
  },
  title: "code",
  list: {
    columns: [
      { field: "plate", sortable: false },
      { field: "vehicle_name", sortable: false },
      { field: "party_name", sortable: false },
      { field: "discount_amount", sortable: false },
      { field: "billed", sortable: false },
      { field: "paid", sortable: false },
      { field: "left", sortable: false },
      { field: "state", sortable: false },
      { field: "starts_at" },
      { field: "ends_at" },
      { field: "phone", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "starts_at", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "returns-today",
        label: "Bugün dönecek",
        field: "returns_today",
        kind: "boolean",
      },
      {
        id: "copy-missing",
        label: "Belgesi verilmedi",
        field: "copy_missing",
        kind: "boolean",
      },
      {
        id: "customer",
        label: { term: "customer" },
        field: "customer",
        kind: "ref",
      },
      { id: "vehicle", label: "Araç", field: "vehicle", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "party_name",
      "phone",
      "plate",
      "vehicle_name",
      "contract_kind",
      "starts_at",
      "ends_at",
      "state",
      "billed",
      "paid",
      "left",
    ],
  },
  print: false,
});

export {
  CHANNELS,
  CONTRACT,
  CONTRACT_STATE_TONES,
  CONTRACT_STATES,
  COVER_KINDS,
  DRIVER_ROLES,
  FUEL_POLICIES,
  KM_LIMIT_MODES,
  NOTICE_KINDS,
  RENTAL_KINDS,
  RESERVATION,
  RESERVATION_STATUS_TONES,
  RESERVATION_STATUSES,
};
