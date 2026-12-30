import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

/** What a renter is charged beside the rent (`trip_chargeback.kind`). */
const CHARGE_KINDS = Object.freeze([
  { value: "toll", label: "Geçiş ücreti" },
  { value: "toll_violation", label: "İhlalli geçiş" },
  { value: "traffic_fine", label: "Trafik cezası" },
  { value: "damage", label: "Hasar" },
  { value: "value_loss", label: "Değer kaybı" },
  { value: "fuel", label: "Eksik yakıt" },
  { value: "extra_km", label: "Km aşımı" },
  { value: "late_return", label: "Geç teslim" },
  { value: "cleaning", label: "Temizlik" },
  { value: "other", label: "Diğer" },
] as const);

/** The kinds that come from the road, not from a return: matched to a rental by the plate. */
const ROAD_KINDS = Object.freeze(
  CHARGE_KINDS.filter(({ value }) =>
    ["toll", "toll_violation", "traffic_fine"].includes(value)
  )
);

/** Where a charge stands; `collected` and `late` are read from its debt and its last day. */
const CHARGE_STATES = Object.freeze([
  { value: "unmatched", label: "Eşleşmeyen" },
  { value: "matched", label: "Yansıtılacak" },
  { value: "late", label: "Son günü geçti" },
  { value: "charged", label: "Tahsil bekliyor" },
  { value: "collected", label: "Tahsil edildi" },
  { value: "disputed", label: "İtirazlı" },
  { value: "waived", label: "Vazgeçildi" },
] as const);

const CHARGE_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  unmatched: "warning",
  matched: "warning",
  late: "danger",
  charged: "info",
  collected: "success",
  disputed: "danger",
  waived: "neutral",
});

/** Ceza ve geçiş (`charges.chargeback`): a toll or a fine, and the rental it is of. */
const CHARGEBACK = defineRecord({
  id: "chargeback",
  module: "charges",
  class: "main",
  channel: "charges.chargeback",
  terms: { one: "chargeback", many: "chargeback.plural" },
  fields: {
    charge_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "toll",
      options: ROAD_KINDS,
    },
    vehicle: {
      kind: "ref",
      label: "Plaka",
      required: true,
      record: "vehicle",
      display: "plate",
    },
    occurred_at: { kind: "wall-time", label: "Ne zaman", required: true },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      required: true,
      min: 1,
    },
    place: { kind: "text", label: "Yer", maxLength: 200, search: true },
    document_no: {
      kind: "text",
      label: "Belge no",
      maxLength: 60,
      search: true,
    },
    notified_on: { kind: "date", label: "Tebliğ günü" },
    due_on: {
      kind: "date",
      label: "Son gün",
      help: "İndirimli ödemenin ya da itirazın son günü.",
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 500 },
    plate: { kind: "text", label: "Plaka", readOnly: true },
    contract: { kind: "text", label: "Kiralama", readOnly: true },
    contract_code: { kind: "text", label: "Sözleşme no", readOnly: true },
    party_name: { kind: "text", label: "Kiracı", readOnly: true },
    fee_amount: {
      kind: "number",
      label: "Hizmet bedeli",
      scale: "kurus",
      readOnly: true,
    },
    total: { kind: "number", label: "Toplam", scale: "kurus", readOnly: true },
    paid: { kind: "number", label: "Ödenen", scale: "kurus", readOnly: true },
    left: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    vehicle_name: { kind: "text", label: "Marka ve model", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: CHARGE_STATES,
    },
    is_matched: {
      kind: "boolean",
      label: "Kiralamaya bağlı",
      readOnly: true,
    },
    driver_notice_on: {
      kind: "date",
      label: "Bildirim yazısı",
      readOnly: true,
    },
    waive_reason: { kind: "text", label: "Vazgeçme nedeni", readOnly: true },
    title: { kind: "text", label: "Kayıt", readOnly: true },
  },
  title: "title",
  list: {
    columns: [
      { field: "plate", sortable: false },
      { field: "vehicle_name", sortable: false },
      { field: "party_name", sortable: false },
      { field: "charge_kind", sortable: false },
      { field: "total", sortable: false },
      { field: "paid", sortable: false },
      { field: "left", sortable: false },
      { field: "state", sortable: false },
      { field: "occurred_at" },
      { field: "due_on" },
      { field: "place", sortable: false },
      { field: "phone", sortable: false },
      { field: "document_no", sortable: false },
      { field: "contract_code", sortable: false },
    ],
    defaultSort: { field: "occurred_at", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "kind", label: "Tür", field: "charge_kind", kind: "choice" },
      { id: "vehicle", label: "Araç", field: "vehicle", kind: "ref" },
      {
        id: "matched",
        label: "Kiralamaya bağlı",
        field: "is_matched",
        kind: "boolean",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "occurred_at",
      "plate",
      "vehicle_name",
      "charge_kind",
      "place",
      "document_no",
      "contract_code",
      "party_name",
      "phone",
      "state",
      "notified_on",
      "due_on",
      "amount",
      "fee_amount",
      "total",
      "paid",
      "left",
    ],
  },
  print: false,
});

export {
  CHARGE_KINDS,
  CHARGE_STATE_TONES,
  CHARGE_STATES,
  CHARGEBACK,
  ROAD_KINDS,
};
