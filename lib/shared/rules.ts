export type {
  Answer,
  Booking,
  ClassPlan,
  FleetStatus,
  FleetVehicle,
  Range,
  Request,
} from "./rules/availability";
export {
  checkAvailability,
  checkExtension,
  classFree,
  freeVehicles,
  overlaps,
} from "./rules/availability";
export type { Cover, CoverKind } from "./rules/cover";
export { deductibleOwed, hasDeductible, isCoverAllowed } from "./rules/cover";
export type {
  DriverFacts,
  DriverLimits,
  Eligibility,
  EligibilityIssue,
} from "./rules/eligibility";
export { checkDriver, drivesCar, yearsBetween } from "./rules/eligibility";
export type { LateReturn } from "./rules/rental-days";
export {
  chargedDays,
  DEFAULT_GRACE_MINUTES,
  lateReturn,
  MIN_CONSUMER_GRACE_MINUTES,
  rentalDays,
  SHORT_RENTAL_DAYS,
} from "./rules/rental-days";
export type { StockFigures, StockSummary } from "./rules/stock";
export { areSharesWhole, stockDays, stockSummary } from "./rules/stock";
export { addMinutes, DAY_MINUTES, minutesBetween } from "./rules/wall-time";
