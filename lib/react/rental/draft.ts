import type { JobDiscount } from "@handijitcom/engine-trip-fleet-and-rental";

import type { Named } from "../kit";
import { discountOfRow } from "../parts/discount";
import type { DiscountCells } from "../parts/discount";
import type { RentalStart } from "../routes";
import { firstRange } from "./ask";
import type { Driver } from "./drivers";
import type { Rental } from "./types";

/** What the wizard holds; null is what the program proposes and the user has not changed. */
type Draft = {
  readonly id: string | null;
  readonly version: number | null;
  readonly reservation: string | null;
  /** The plan's own row of the record being written: it does not stand in its own way. */
  readonly except: string | null;
  readonly kind: "long_term" | "short";
  readonly startsAt: string;
  readonly endsAt: string;
  /** The class asked and paid for. */
  readonly priceClass: string | null;
  readonly pickupPlace: string;
  readonly returnPlace: string;
  /** The class of the vehicle given; another than asked is given for the same price. */
  readonly vehicleClass: string | null;
  readonly vehicle: string | null;
  readonly extras: Readonly<Record<string, number>>;
  readonly total: number | null;
  /** The dates a short rental's typed total is of. */
  readonly totalOf: { readonly startsAt: string; readonly endsAt: string };
  readonly manualReason: string;
  /** Taken off the whole of the price above. */
  readonly discount: JobDiscount | null;
  readonly kmLimitMode: "daily" | "total" | "unlimited";
  readonly kmLimit: number | null;
  readonly extraKmPrice: number | null;
  readonly customer: Named | null;
  readonly isConsumer: boolean;
  readonly drivers: readonly Driver[];
  readonly coverKind: "kasko" | "own_cover" | null;
  readonly coverDeductible: number | null;
  readonly personalAccident: boolean;
  readonly fuelPolicy: "full_to_full" | "prepaid" | "same_level";
  readonly specialTerms: string;
};

const EMPTY: Draft = {
  id: null,
  version: null,
  reservation: null,
  except: null,
  kind: "short",
  ...firstRange(),
  priceClass: null,
  pickupPlace: "",
  returnPlace: "",
  vehicleClass: null,
  vehicle: null,
  extras: {},
  total: null,
  totalOf: { startsAt: "", endsAt: "" },
  manualReason: "",
  discount: null,
  kmLimitMode: "daily",
  kmLimit: null,
  extraKmPrice: null,
  customer: null,
  isConsumer: true,
  drivers: [],
  coverKind: null,
  coverDeductible: null,
  personalAccident: false,
  fuelPolicy: "same_level",
  specialTerms: "",
};

/** A place of the plan: its days, and its vehicle or class when one was pressed. */
const draftFromStart = (start: RentalStart | undefined): Draft => ({
  ...EMPTY,
  ...firstRange(),
  ...(start === undefined
    ? {}
    : { startsAt: start.startsAt, endsAt: start.endsAt }),
  priceClass: start?.vehicleClass ?? null,
  vehicleClass: start?.vehicleClass ?? null,
  vehicle: start?.vehicle ?? null,
});

type Booking = DiscountCells & {
  readonly id: string;
  readonly pickup_at: string;
  readonly return_at: string;
  readonly vehicle_class: string;
  readonly vehicle: string | null;
  readonly pickup_place: string | null;
  readonly return_place: string | null;
};
const draftFromReservation = (booking: Booking): Draft => ({
  ...EMPTY,
  reservation: booking.id,
  except: booking.id,
  startsAt: booking.pickup_at,
  endsAt: booking.return_at,
  priceClass: booking.vehicle_class,
  vehicleClass: booking.vehicle_class,
  vehicle: booking.vehicle,
  pickupPlace: booking.pickup_place ?? "",
  returnPlace: booking.return_place ?? "",
  discount: discountOfRow(booking).discount,
});

/** A contract whose vehicle is not given yet, opened again. */
const draftFromRental = (rental: Rental, vehicleClass: string): Draft => ({
  ...EMPTY,
  id: rental.id,
  version: rental.version,
  except: rental.lines.at(-1)?.id ?? null,
  kind: rental.kind,
  startsAt: rental.startsAt,
  endsAt: rental.endsAt,
  priceClass: rental.price.vehicleClass,
  pickupPlace: rental.pickupPlace,
  returnPlace: rental.returnPlace,
  vehicleClass,
  vehicle: rental.lines.at(-1)?.vehicle ?? null,
  extras: Object.fromEntries(
    rental.price.extras.map(({ extra, qty }) => [extra, qty])
  ),
  total:
    rental.kind === "long_term" || rental.isPriceManual ? rental.gross : null,
  totalOf: { startsAt: rental.startsAt, endsAt: rental.endsAt },
  manualReason: rental.manualReason,
  discount: rental.discount,
  kmLimitMode: rental.kmLimitMode,
  kmLimit: rental.kmLimit,
  extraKmPrice: rental.extraKmPrice,
  customer: { id: rental.customer.id, name: rental.customer.name },
  isConsumer: rental.isConsumer,
  drivers: rental.drivers.map((driver) => ({
    key: driver.id,
    customer: { id: driver.customer, name: driver.name },
    facts: {
      id_kind: driver.id_kind,
      id_no: driver.id_no,
      passport_country: driver.passport_country || null,
      birth_date: driver.birth_on,
      licence_no: driver.licence_no,
      licence_class: driver.licence_class,
      licence_issued_on: driver.licence_issued_on,
      licence_valid_until: driver.licence_valid_until,
      address: driver.address,
    },
    overrideReason: driver.override_reason,
    isKnown: true,
  })),
  coverKind: rental.coverKind,
  coverDeductible: rental.coverDeductible,
  personalAccident: rental.personalAccident,
  fuelPolicy: rental.fuelPolicy,
  specialTerms: rental.specialTerms,
});

export type { Booking, Draft };
export { draftFromRental, draftFromReservation, draftFromStart };
