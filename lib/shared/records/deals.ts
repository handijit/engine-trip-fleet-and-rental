import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

const DEAL_STAGES = Object.freeze([
  { value: "deposit", label: "Satış açıldı" },
  { value: "credit_pending", label: "Kredi bekleniyor" },
  { value: "notary", label: "Noter" },
  { value: "delivered", label: "Teslim edildi" },
  { value: "cancelled", label: "İptal" },
] as const);

const DEAL_STAGE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  deposit: "warning",
  credit_pending: "warning",
  notary: "info",
  delivered: "success",
  cancelled: "neutral",
});

const DEAL_PAYMENT_WAYS = Object.freeze([
  { value: "secure_payment", label: "Güvenli ödeme sistemi" },
  { value: "credit", label: "Kredi" },
  { value: "mixed", label: "Kredi ve güvenli ödeme sistemi" },
] as const);

const CREDIT_STATUSES = Object.freeze([
  { value: "applied", label: "Başvuruldu" },
  { value: "approved", label: "Onaylandı" },
  { value: "rejected", label: "Reddedildi" },
] as const);

const CREDIT_STATUS_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  applied: "warning",
  approved: "success",
  rejected: "danger",
});

const BY_CREDIT = { field: "payment_way", is: ["credit", "mixed"] } as const;
const money = (label: string) =>
  ({ kind: "number", label, scale: "kurus" }) as const;

const dealIssues = (row: Readonly<Record<string, unknown>>): FieldIssue[] => {
  const issues: FieldIssue[] = [];
  const value = (row["tradein_value"] ?? null) as number | null;
  if ((row["tradein"] ?? null) !== null && value === null)
    issues.push({
      field: "tradein_value",
      message: "Takas aracına verilen değeri yazın.",
    });
  if ((row["tradein"] ?? null) === null && value !== null)
    issues.push({ field: "tradein", message: "Takas aracını seçin." });
  if (
    ((row["credit_amount"] ?? 0) as number) + (value ?? 0) >
    (row["price"] as number) - ((row["discount_amount"] ?? 0) as number)
  )
    issues.push({
      field: "credit_amount",
      message: "Kredi ve takas toplamı satış fiyatını aşıyor.",
    });
  return issues;
};

/** Satış (`deals.deal`): a stock vehicle promised to a buyer, until it is given at the notary. */
const DEAL = defineRecord({
  id: "deal",
  module: "deals",
  class: "main",
  channel: "deals.deal",
  terms: { one: "deal", many: "deal.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true, search: true },
    vehicle: {
      kind: "ref",
      label: { term: "stockVehicle" },
      record: "stock_vehicle",
      display: "plate",
      required: true,
    },
    buyer: {
      kind: "ref",
      label: "Alıcı",
      record: "customer",
      display: "name",
      table: "party_account",
      required: true,
    },
    salesperson: {
      kind: "ref",
      label: "Satış danışmanı",
      record: "employee",
      display: "name",
      table: "employee_staff",
    },
    price: { ...money("Satış fiyatı"), required: true, min: 1 },
    below_min_reason: {
      kind: "text",
      label: "En düşük fiyatın altında satma nedeni",
      maxLength: 300,
    },
    payment_way: {
      kind: "choice",
      label: "Ödeme yolu",
      required: true,
      default: "secure_payment",
      options: DEAL_PAYMENT_WAYS,
      help: "Nakit, havale ve EFT payı güvenli ödeme sisteminden geçer (Ticaret Yön. md. 26).",
    },
    credit_bank: {
      kind: "text",
      label: "Kredi veren banka",
      maxLength: 60,
      visibleWhen: BY_CREDIT,
    },
    credit_amount: { ...money("Kredi tutarı"), min: 1, visibleWhen: BY_CREDIT },
    credit_status: {
      kind: "choice",
      label: "Kredi durumu",
      options: CREDIT_STATUSES,
      visibleWhen: BY_CREDIT,
    },
    tradein: {
      kind: "ref",
      label: "Takas aracı",
      record: "appraisal",
      display: "title",
      help: "Alım ve takas listesinde takas için değerlendirilen araç.",
    },
    tradein_value: { ...money("Takas değeri"), min: 1 },
    notary_on: { kind: "date", label: "Noter günü" },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 500 },
    plate: { kind: "text", label: "Plaka", readOnly: true },
    title: { kind: "text", label: "Araç", readOnly: true },
    buyer_name: { kind: "text", label: "Alıcı", readOnly: true },
    buyer_phone: { kind: "phone", label: "Telefon", readOnly: true },
    discount_amount: { ...money("İskonto"), readOnly: true },
    net: { ...money("Tutar"), readOnly: true },
    paid: { ...money("Ödenen"), readOnly: true },
    left: { ...money("Kalan"), readOnly: true },
    stage: {
      kind: "choice",
      label: "Aşama",
      readOnly: true,
      options: DEAL_STAGES,
    },
    opened_on: { kind: "date", label: "Açıldığı gün", readOnly: true },
    delivered_on: { kind: "date", label: "Teslim günü", readOnly: true },
    cancel_reason: { kind: "text", label: "İptal nedeni", readOnly: true },
  },
  title: "code",
  rules: dealIssues,
  list: {
    columns: [
      { field: "plate", sortable: false },
      { field: "buyer_name", sortable: false },
      { field: "price" },
      { field: "discount_amount", sortable: false },
      { field: "net" },
      { field: "tradein_value", sortable: false },
      { field: "paid", sortable: false },
      { field: "left", sortable: false },
      { field: "title", sortable: false },
      { field: "stage", sortable: false },
      { field: "opened_on", sortable: false },
      { field: "notary_on" },
      { field: "delivered_on", sortable: false },
      { field: "buyer_phone", sortable: false },
      { field: "payment_way", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "stage", label: "Aşama", field: "stage", kind: "choice" },
      {
        id: "salesperson",
        label: "Satış danışmanı",
        field: "salesperson",
        kind: "ref",
      },
      { id: "buyer", label: "Alıcı", field: "buyer", kind: "ref" },
      {
        id: "vehicle",
        label: { term: "stockVehicle" },
        field: "vehicle",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "plate",
      "title",
      "buyer_name",
      "buyer_phone",
      "salesperson",
      "price",
      "discount_amount",
      "net",
      "paid",
      "left",
      "payment_way",
      "credit_bank",
      "credit_amount",
      "tradein_value",
      "notary_on",
      "delivered_on",
      "stage",
    ],
  },
  print: false,
});

export {
  CREDIT_STATUS_TONES,
  CREDIT_STATUSES,
  DEAL,
  DEAL_PAYMENT_WAYS,
  DEAL_STAGE_TONES,
  DEAL_STAGES,
};
