import { documentFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";
import { omit } from "../omit";

/** What a movement of the till is, as the user reads it. */
const MOVEMENT_KINDS = Object.freeze([
  { value: "collection", label: "Tahsilat" },
  { value: "down_payment", label: "Kapora" },
  { value: "refund", label: "Tahsilat iadesi" },
  { value: "payment", label: "Ödeme" },
  { value: "expense", label: "Gider" },
  { value: "income", label: "Gelir" },
  { value: "deposit", label: "Teminat" },
  { value: "deposit_refund", label: "Teminat iadesi" },
  { value: "adjustment", label: "Düzeltme" },
] as const);

const PAYMENT_WAYS = Object.freeze([
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "wire_transfer", label: "Havale" },
] as const);

const DEPOSIT_KIND_OPTIONS = Object.freeze([
  { value: "card_hold", label: "Kart provizyonu" },
  { value: "cash", label: "Nakit" },
  { value: "transfer", label: "Havale" },
] as const);

/** Where a deposit stands; the last is its hold's end day near, read from the day. */
const DEPOSIT_STATES = Object.freeze([
  { value: "held", label: "Tutuluyor" },
  { value: "expiring", label: "Provizyon süresi doluyor" },
  { value: "partly_captured", label: "Kısmen kesildi" },
  { value: "captured", label: "Kesildi" },
  { value: "released", label: "Serbest bırakıldı" },
  { value: "refunded", label: "İade edildi" },
] as const);

const DEPOSIT_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  held: "warning",
  expiring: "danger",
  partly_captured: "info",
  captured: "neutral",
  released: "success",
  refunded: "success",
});

const CUSTOMER_REF = {
  kind: "ref",
  label: { term: "customer" },
  record: "customer",
  display: "name",
  table: "party_account",
  readOnly: true,
} as const;

/** Tahsilat ve ödeme (`billing.payment`): the money's own rows; one is taken back, never changed. */
const PAYMENT = defineRecord({
  id: "payment",
  module: "billing",
  class: "main",
  channel: "billing.payment",
  terms: { one: "payment", many: "payment.plural" },
  fields: {
    number: { kind: "text", label: "Makbuz no", readOnly: true, search: true },
    date: { kind: "date", label: "Tarih", readOnly: true },
    customer: CUSTOMER_REF,
    party_name: { kind: "text", label: "Kim", readOnly: true },
    movement_kind: {
      kind: "choice",
      label: "Tür",
      readOnly: true,
      options: MOVEMENT_KINDS,
    },
    method: {
      kind: "choice",
      label: "Ödeme türü",
      readOnly: true,
      options: PAYMENT_WAYS,
    },
    account_name: { kind: "text", label: "Hesap", readOnly: true },
    description: { kind: "text", label: "Açıklama", readOnly: true },
    amount: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    is_taken_back: { kind: "boolean", label: "Geri alındı", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "party_name", sortable: false },
      { field: "movement_kind", sortable: false },
      { field: "description", sortable: false },
      { field: "amount", sortable: false },
      { field: "method", sortable: false },
      { field: "account_name", sortable: false },
      { field: "date" },
      { field: "number", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "movement_kind", kind: "choice" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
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
      "number",
      "date",
      "party_name",
      "movement_kind",
      "method",
      "account_name",
      "description",
      "amount",
    ],
  },
  print: false,
});

/** Teminat (`billing.deposit`): money or a card's hold kept against a rental. */
const DEPOSIT = defineRecord({
  id: "deposit",
  module: "billing",
  class: "main",
  channel: "billing.deposit",
  terms: { one: "deposit", many: "deposit.plural" },
  fields: {
    customer: CUSTOMER_REF,
    party_name: { kind: "text", label: "Kim", readOnly: true, search: true },
    reference: { kind: "text", label: "Ne için", readOnly: true },
    source_type: { kind: "text", label: "Kayıt türü", readOnly: true },
    source_id: { kind: "text", label: "Kayıt", readOnly: true },
    taken_on: { kind: "date", label: "Alındı", readOnly: true },
    deposit_kind: {
      kind: "choice",
      label: "Nasıl",
      readOnly: true,
      options: DEPOSIT_KIND_OPTIONS,
    },
    amount: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    captured: {
      kind: "number",
      label: "Kesilen",
      scale: "kurus",
      readOnly: true,
    },
    left: { kind: "number", label: "Tutulan", scale: "kurus", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    hold_ref: { kind: "text", label: "Provizyon no", readOnly: true },
    hold_expires_on: {
      kind: "date",
      label: "Provizyon bitişi",
      readOnly: true,
    },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: DEPOSIT_STATES,
    },
    note: { kind: "text", label: "Not", readOnly: true },
  },
  title: "reference",
  list: {
    columns: [
      { field: "party_name", sortable: false },
      { field: "reference", sortable: false },
      { field: "amount", sortable: false },
      { field: "captured", sortable: false },
      { field: "left", sortable: false },
      { field: "state", sortable: false },
      { field: "deposit_kind", sortable: false },
      { field: "taken_on" },
      { field: "hold_expires_on", sortable: false },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "taken_on", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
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
      "taken_on",
      "party_name",
      "phone",
      "reference",
      "deposit_kind",
      "state",
      "hold_ref",
      "hold_expires_on",
      "amount",
      "captured",
      "left",
    ],
  },
  print: false,
});

/** Fatura (`billing.invoice`): a rental's, a charge's or a sale's, or the return of one. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    // It is due when its record's debt is; what it is for is its reference.
    ...omit(documentFields(), "account", "due_date", "note"),
    customer: CUSTOMER_REF,
    reference: { kind: "text", label: "Ne için", readOnly: true },
    lacks_e_document: {
      kind: "boolean",
      label: "e-Belgesi girilmemiş",
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "status", sortable: false, priority: 1 },
      { field: "payable" },
      { field: "e_document_number", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "type", label: "Tür", field: "document_type", kind: "choice" },
      {
        id: "no-e-document",
        label: "e-Belgesi girilmemiş",
        field: "lacks_e_document",
        kind: "boolean",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "status",
      "subtotal",
      "vat_total",
      "payable",
      "e_document_number",
    ],
  },
  print: false,
});

export {
  DEPOSIT,
  DEPOSIT_KIND_OPTIONS,
  DEPOSIT_STATE_TONES,
  DEPOSIT_STATES,
  INVOICE,
  MOVEMENT_KINDS,
  PAYMENT,
  PAYMENT_WAYS,
};
