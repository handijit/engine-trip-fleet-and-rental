import { contactFields, contactFilters } from "@handijitcom/domain-party";
import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";
import { isTckn } from "@handijitcom/tr";

import { omit } from "../omit";

/** What a card is to the company; the first is a new one's. */
const CUSTOMER_KINDS = Object.freeze([
  { value: "person", label: "Bireysel" },
  { value: "company", label: "Kurumsal" },
  { value: "supplier", label: "Tedarikçi" },
  { value: "partner", label: "Ortak" },
  { value: "owner", label: "Araç sahibi" },
] as const);

/** The cards the company owes: their statement says what they were paid, not what they paid. */
const SUPPLIER_KINDS: readonly string[] = Object.freeze([
  "supplier",
  "partner",
  "owner",
]);

const ID_KINDS = Object.freeze([
  { value: "tckn", label: "T.C. kimlik no" },
  { value: "foreign_id", label: "Yabancı kimlik no" },
  { value: "passport", label: "Pasaport" },
] as const);

const card = omit(
  contactFields({
    kinds: CUSTOMER_KINDS,
    person: true,
    opening: "both",
  }),
  "source",
  "person_no",
  "card_no",
  "qr_code",
  "preferred_channel"
);

const FIELDS: FieldMap = {
  ...card,
  phone: { ...card.phone, required: true } as FieldMap[string],
  risky: {
    kind: "boolean",
    label: "Riskli",
    default: false,
    help: "Seçildiği yerde kırmızı uyarı görünür; işi durdurmaz.",
  },
  risk_reason: {
    kind: "text",
    label: "Risk nedeni",
    multiline: true,
    maxLength: 300,
  },
  id_kind: { kind: "choice", label: "Kimlik türü", options: ID_KINDS },
  id_no: {
    kind: "text",
    label: "Kimlik ya da pasaport no",
    maxLength: 30,
    help: "T.C. kimlik numarası boş bırakılırsa vergi no alanından alınır.",
  },
  passport_country: {
    kind: "text",
    label: "Pasaportun ülkesi",
    maxLength: 60,
  },
  licence_no: { kind: "text", label: "Ehliyet no", maxLength: 30 },
  licence_class: {
    kind: "text",
    label: "Ehliyet sınıfı",
    maxLength: 30,
    help: "Ehliyette yazdığı gibi; birden çoksa virgülle ayırın.",
  },
  licence_issued_on: { kind: "date", label: "Ehliyetin veriliş tarihi" },
  licence_valid_until: { kind: "date", label: "Ehliyetin geçerlilik tarihi" },
  is_buyer: { kind: "boolean", label: "Bizden araç aldı", readOnly: true },
  is_seller: { kind: "boolean", label: "Bize araç sattı", readOnly: true },
  is_creditor: {
    kind: "boolean",
    label: "Borçlu olduğumuz",
    readOnly: true,
  },
  last_vehicle: { kind: "text", label: "Son aracı", readOnly: true },
};

type CustomerRow = Readonly<Record<string, unknown>>;

const customerIssues = (row: CustomerRow): FieldIssue[] => {
  const issues: FieldIssue[] = [];
  if (row["risky"] === true && (row["risk_reason"] ?? "") === "")
    issues.push({ field: "risk_reason", message: "Neden riskli, yazın." });
  if (row["id_kind"] === "passport" && (row["passport_country"] ?? "") === "")
    issues.push({
      field: "passport_country",
      message: "Pasaportun ülkesini yazın.",
    });
  if (
    row["id_kind"] === "tckn" &&
    typeof row["id_no"] === "string" &&
    !isTckn(row["id_no"])
  )
    issues.push({
      field: "id_no",
      message: "T.C. kimlik numarası 11 hanedir; numarayı kontrol edin.",
    });
  if (
    typeof row["licence_issued_on"] === "string" &&
    typeof row["licence_valid_until"] === "string" &&
    row["licence_valid_until"] <= row["licence_issued_on"]
  )
    issues.push({
      field: "licence_valid_until",
      message: "Geçerlilik tarihi veriliş tarihinden sonra olmalı.",
    });
  return issues;
};

/**
 * Müşteri (`party.account`): domain-party's contact with its TRY account, and `trip_customer`
 * beside it. The record's id is the account's.
 */
const CUSTOMER = defineRecord({
  id: "customer",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "customer", many: "customer.plural" },
  fields: FIELDS,
  title: "name",
  rules: customerIssues,
  list: {
    columns: [
      { field: "name" },
      { field: "last_vehicle", sortable: false },
      { field: "balance" },
      { field: "phone" },
      { field: "last_movement" },
      { field: "kind" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      ...contactFilters(["kind", "debtor", "overdue"]),
      {
        id: "creditor",
        label: "Borçlu olduğumuz",
        field: "is_creditor",
        kind: "boolean",
      },
      { id: "risky", label: "Riskli", field: "risky", kind: "boolean" },
      { id: "buyer", label: "Alıcı", field: "is_buyer", kind: "boolean" },
      { id: "seller", label: "Satıcı", field: "is_seller", kind: "boolean" },
    ],
  },
  import: {
    duplicates: ["phone", "tax_number"],
    headers: {
      name: ["müşteri", "müşteri adı", "ad soyad", "ünvan", "isim"],
      phone: ["telefon", "cep", "cep telefonu", "gsm"],
      tax_number: ["tckn", "vkn", "tc kimlik no", "vergi no"],
      opening_balance: ["borç", "bakiye", "önceki borcu"],
      licence_no: ["ehliyet", "sürücü belgesi no"],
    },
  },
  export: {
    columns: [
      "name",
      "kind",
      "phone",
      "email",
      "tax_number",
      "tax_office",
      "address",
      "district",
      "city",
      "birth_date",
      "id_kind",
      "id_no",
      "passport_country",
      "licence_no",
      "licence_class",
      "licence_issued_on",
      "licence_valid_until",
      "risky",
      "risk_reason",
      "balance",
    ],
  },
  print: false,
});

export { CUSTOMER, CUSTOMER_KINDS, ID_KINDS, SUPPLIER_KINDS };
