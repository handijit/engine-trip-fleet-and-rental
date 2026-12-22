import type { TextRef } from "@handijitcom/engine-kit";

/** The vehicle classes a rental starts with (engine document section 1.1); all can be changed. */
const READY_CLASSES = Object.freeze([
  { code: "EKO", name: "Ekonomi", min_driver_age: 21, min_licence_years: 1 },
  { code: "ORT", name: "Orta", min_driver_age: 21, min_licence_years: 2 },
  { code: "UST", name: "Üst", min_driver_age: 25, min_licence_years: 3 },
  { code: "SUV", name: "SUV", min_driver_age: 25, min_licence_years: 3 },
  { code: "TIC", name: "Ticari", min_driver_age: 23, min_licence_years: 2 },
] as const);

/**
 * The extras a rental starts with, out of use until the user writes their prices. No damage
 * waiver is among them (Kiralama Yön. md. 16/10, 17/3), nor the toll tag (md. 13/6).
 */
const READY_EXTRAS = Object.freeze([
  { name: "Ek sürücü", per: "day" },
  { name: "Bebek koltuğu", per: "day" },
  { name: "Navigasyon", per: "day" },
  { name: "Tek yön farkı", per: "rental" },
] as const);

/** The mark of an extra charged by the day; one without it is charged once a rental. */
const PER_DAY = "per_day";

/** The name of the plan a vehicle's regular maintenance has. */
const MAINTENANCE_PLAN: TextRef = "Periyodik bakım";

/**
 * The papers kept beside a rental. The first two are asked for before a consumer is charged for
 * a damage and for a value loss (Kiralama Yön. md. 16/5, 16/9).
 */
const EXPERT_REPORT = "expert_report";
const VALUE_LOSS_PAPER = "value_loss_agreement";
const RENTAL_PAPERS = Object.freeze([
  { value: EXPERT_REPORT, label: "Eksper raporu" },
  { value: VALUE_LOSS_PAPER, label: "Değer kaybı anlaşması ya da kararı" },
  { value: "accident_report", label: "Kaza tutanağı" },
  { value: "invoice", label: "Fatura ya da fiş" },
  { value: "signed_contract", label: "İmzalı sözleşme" },
  { value: "other", label: "Diğer" },
] as const);

export {
  EXPERT_REPORT,
  RENTAL_PAPERS,
  VALUE_LOSS_PAPER,
  MAINTENANCE_PLAN,
  PER_DAY,
  READY_CLASSES,
  READY_EXTRAS,
};
