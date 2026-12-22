/** The licence classes that drive a car (KTK, Karayolları Trafik Yön. md. 75): B and those over it. */
const CAR_LICENCES: ReadonlySet<string> = new Set([
  "B",
  "BE",
  "C1",
  "C1E",
  "C",
  "CE",
  "D1",
  "D1E",
  "D",
  "DE",
]);

type DriverFacts = {
  readonly birthOn: string | null;
  /** As the licence says it; several classes may stand side by side ("A2, B"). */
  readonly licenceClass: string;
  readonly licenceIssuedOn: string | null;
  readonly licenceValidUntil: string | null;
};

/** What a class of vehicles asks of its driver. */
type DriverLimits = {
  readonly minAge: number;
  readonly minLicenceYears: number;
};

type EligibilityIssue =
  /** The law's own: the vehicle is never handed over, with a reason either (md. 17/1). */
  | "licenceClass"
  | "licenceExpired"
  | "licenceMissing"
  /** The company's rule: written with a reason. */
  | "age"
  | "licenceYears"
  | "birthMissing";

const BLOCKING: ReadonlySet<EligibilityIssue> = new Set([
  "licenceClass",
  "licenceExpired",
  "licenceMissing",
]);

type Eligibility = {
  readonly isEligible: boolean;
  /** No reason lets this driver drive. */
  readonly isBlocked: boolean;
  readonly issues: readonly EligibilityIssue[];
};

/** Whole years from a day to another; one born on 29 February has the birthday on 1 March. */
const yearsBetween = (from: string, to: string): number =>
  Number(to.slice(0, 4)) -
  Number(from.slice(0, 4)) -
  (to.slice(5) < from.slice(5) ? 1 : 0);

/** Whether one of the classes written drives a car. */
const drivesCar = (licenceClass: string): boolean =>
  licenceClass
    .toLocaleUpperCase("en")
    .split(/[^A-Z0-9]+/)
    .some((one) => CAR_LICENCES.has(one));

/** Whether a driver may take a vehicle of a class on the day it is handed over. */
const checkDriver = (
  driver: DriverFacts,
  limits: DriverLimits,
  pickupOn: string
): Eligibility => {
  const issues: EligibilityIssue[] = [];
  if (driver.licenceClass === "" || driver.licenceIssuedOn === null)
    issues.push("licenceMissing");
  else {
    if (!drivesCar(driver.licenceClass)) issues.push("licenceClass");
    if (yearsBetween(driver.licenceIssuedOn, pickupOn) < limits.minLicenceYears)
      issues.push("licenceYears");
  }
  if (driver.licenceValidUntil !== null && driver.licenceValidUntil < pickupOn)
    issues.push("licenceExpired");
  if (driver.birthOn === null) issues.push("birthMissing");
  else if (yearsBetween(driver.birthOn, pickupOn) < limits.minAge)
    issues.push("age");
  return {
    isEligible: issues.length === 0,
    isBlocked: issues.some((issue) => BLOCKING.has(issue)),
    issues,
  };
};

export type { DriverFacts, DriverLimits, Eligibility, EligibilityIssue };
export { checkDriver, drivesCar, yearsBetween };
