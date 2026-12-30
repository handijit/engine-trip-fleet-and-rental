import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";
import { BODIES, FUELS, GEARS } from "./vehicles";

/** Where a wanted vehicle stands; what matches it is read from the stock. */
const WANTED_STATES = Object.freeze([
  { value: "matched", label: "Eşleşen var" },
  { value: "open", label: "Açık" },
  { value: "closed", label: "Kapalı" },
] as const);

const WANTED_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  matched: "success",
  open: "warning",
  closed: "neutral",
});

/** What a wanted vehicle is looked for by; one of them at least is written. */
const SOUGHT = [
  "make",
  "model",
  "year_min",
  "year_max",
  "km_max",
  "budget_max",
  "fuel",
  "transmission",
  "body",
] as const;

const year = (label: string) =>
  ({
    kind: "integer",
    label,
    min: 1900,
    max: 2100,
    grouping: false,
  }) as const;

const wantedIssues = (row: Readonly<Record<string, unknown>>): FieldIssue[] => {
  const issues: FieldIssue[] = [];
  if (SOUGHT.every((field) => (row[field] ?? null) === null))
    issues.push({
      field: "make",
      message: "Ne aradığını yazın: marka, model, yıl, km ya da bütçe.",
    });
  if (
    typeof row["year_min"] === "number" &&
    typeof row["year_max"] === "number" &&
    row["year_max"] < row["year_min"]
  )
    issues.push({
      field: "year_max",
      message: "En yeni yıl en eski yıldan küçük olamaz.",
    });
  return issues;
};

/** Arayış (`wanted.wanted`): the vehicle a customer waits for. */
const WANTED = defineRecord({
  id: "wanted",
  module: "wanted",
  class: "main",
  channel: "wanted.wanted",
  terms: { one: "wanted", many: "wanted.plural" },
  fields: {
    customer: {
      kind: "ref",
      label: { term: "customer" },
      record: "customer",
      display: "name",
      table: "party_account",
      required: true,
    },
    make: { kind: "text", label: "Marka", maxLength: 60, search: true },
    model: { kind: "text", label: "Model", maxLength: 60, search: true },
    year_min: year("En eski yıl"),
    year_max: year("En yeni yıl"),
    km_max: { kind: "integer", label: "En çok km", min: 0, max: 5_000_000 },
    budget_max: { kind: "number", label: "Bütçe", scale: "kurus", min: 1 },
    fuel: { kind: "choice", label: "Yakıt", options: FUELS },
    transmission: { kind: "choice", label: "Vites", options: GEARS },
    body: { kind: "choice", label: "Kasa tipi", options: BODIES },
    expires_on: {
      kind: "date",
      label: "Son gün",
      help: "Bu günden sonra arayış kendiliğinden kapanır. Boş bırakılırsa kapatılana kadar açık kalır.",
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 500 },
    customer_name: { kind: "text", label: "Müşteri", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    sought: { kind: "text", label: "Aranan", readOnly: true },
    matches: { kind: "integer", label: "Eşleşen araç", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: WANTED_STATES,
    },
    is_to_tell: {
      kind: "boolean",
      label: "Haber verilecek",
      readOnly: true,
    },
    close_reason: { kind: "text", label: "Kapanış nedeni", readOnly: true },
  },
  title: "sought",
  rules: wantedIssues,
  list: {
    columns: [
      { field: "customer_name", sortable: false },
      { field: "sought", sortable: false },
      { field: "budget_max" },
      { field: "matches", sortable: false },
      { field: "state", sortable: false },
      { field: "expires_on" },
      { field: "phone", sortable: false },
      { field: "note", sortable: false },
    ],
    defaultSort: { field: "expires_on", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "to-tell",
        label: "Haber verilecek",
        field: "is_to_tell",
        kind: "boolean",
      },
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
      "customer_name",
      "phone",
      "make",
      "model",
      "year_min",
      "year_max",
      "km_max",
      "budget_max",
      "fuel",
      "transmission",
      "body",
      "expires_on",
      "state",
      "note",
    ],
  },
  print: false,
});

export { WANTED, WANTED_STATE_TONES, WANTED_STATES };
