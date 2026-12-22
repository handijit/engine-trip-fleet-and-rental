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

export { MAINTENANCE_PLAN, PER_DAY, READY_CLASSES, READY_EXTRAS };
