import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";
import { BODIES } from "./vehicles";

const APPRAISAL_PURPOSES = Object.freeze([
  { value: "purchase", label: "Alım" },
  { value: "tradein", label: "Takas" },
  { value: "consignment", label: "Konsinye" },
] as const);

/** Where an appraisal stands; `expired` is read from its last day. */
const APPRAISAL_STATES = Object.freeze([
  { value: "open", label: "Açık" },
  { value: "accepted", label: "Alındı" },
  { value: "rejected", label: "Reddedildi" },
  { value: "expired", label: "Süresi doldu" },
] as const);

const APPRAISAL_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  open: "warning",
  accepted: "success",
  rejected: "neutral",
  expired: "danger",
});

const money = (label: string) =>
  ({ kind: "number", label, scale: "kurus", min: 1 }) as const;

/** Değerlendirme (`stock.appraisal`): what a vehicle offered to the gallery is worth to it. */
const APPRAISAL = defineRecord({
  id: "appraisal",
  module: "stock",
  class: "main",
  channel: "stock.appraisal",
  terms: { one: "appraisal", many: "appraisal.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true, search: true },
    customer: {
      kind: "ref",
      label: "Aracın sahibi",
      record: "customer",
      display: "name",
      table: "party_account",
      required: true,
    },
    purpose: {
      kind: "choice",
      label: "Ne için",
      required: true,
      default: "purchase",
      options: APPRAISAL_PURPOSES,
    },
    plate: { kind: "text", label: "Plaka", maxLength: 15, search: true },
    vin: { kind: "text", label: "Şasi no", maxLength: 20, search: true },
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
    km: { kind: "integer", label: "Km", min: 0, max: 5_000_000 },
    body: { kind: "choice", label: "Kasa tipi", options: BODIES },
    /** The sketch's marks, as JSON: the vehicle they stand on is not ours yet. */
    findings: { kind: "text", label: "Bulgular", maxLength: 40_000 },
    asked_price: money("İstenen fiyat"),
    offered_price: money("Verilen değer"),
    valid_until: {
      kind: "date",
      label: "Geçerli olduğu son gün",
      required: true,
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 500 },
    title: { kind: "text", label: "Araç", readOnly: true },
    customer_name: { kind: "text", label: "Kimden", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    appraised_on: { kind: "date", label: "Değerlendirildi", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: APPRAISAL_STATES,
    },
    stock_vehicle: { kind: "text", label: "Stok kartı", readOnly: true },
    deal: { kind: "text", label: "Satış", readOnly: true },
  },
  title: "title",
  list: {
    columns: [
      { field: "plate" },
      { field: "title", sortable: false },
      { field: "customer_name", sortable: false },
      { field: "asked_price", sortable: false },
      { field: "offered_price" },
      { field: "state", sortable: false },
      { field: "purpose", sortable: false },
      { field: "km", sortable: false },
      { field: "appraised_on", sortable: false },
      { field: "valid_until" },
      { field: "phone", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "valid_until", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "purpose", label: "Ne için", field: "purpose", kind: "choice" },
      {
        id: "customer",
        label: { term: "customer" },
        field: "customer",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "customer_name",
      "phone",
      "purpose",
      "plate",
      "make",
      "model",
      "model_year",
      "km",
      "asked_price",
      "offered_price",
      "valid_until",
      "state",
      "note",
    ],
  },
  print: false,
});

export {
  APPRAISAL,
  APPRAISAL_PURPOSES,
  APPRAISAL_STATE_TONES,
  APPRAISAL_STATES,
};
