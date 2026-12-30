import type { JobDiscount } from "@handijitcom/engine-trip-fleet-and-rental";

import type { HeldDeposit } from "../dialogs/deposit";

/** A deposit as the rental's page lists it. */
type RentalDeposit = HeldDeposit & {
  readonly amount: number;
  readonly state: string;
  readonly taken_on: string;
  readonly hold_expires_on: string | null;
};
/** One look at a vehicle: as it was given or as it came back. */
type Slip = {
  readonly id: string;
  readonly at: string;
  readonly km: number;
  readonly fuel: number;
  readonly isClean: boolean;
  readonly note: string;
  readonly checklist: readonly {
    readonly name: string;
    readonly isThere: boolean;
  }[];
  readonly isSigned: boolean;
  readonly givenAs: "" | "electronic" | "paper";
};
type Line = {
  readonly id: string;
  readonly vehicle: string;
  readonly plate: string;
  readonly title: string;
  readonly body: string | null;
  readonly km: number | null;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly returnedAt: string | null;
  readonly status: string;
  readonly swapReason: string;
  readonly out: Slip | null;
  readonly in: Slip | null;
};
/** `rental.contract.detail`. */
type Rental = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly status: "cancelled" | "closed" | "draft" | "open" | "returned";
  readonly isSettled: boolean;
  readonly isLate: boolean;
  readonly kind: "long_term" | "short";
  readonly isConsumer: boolean;
  readonly isRegulated: boolean;
  readonly customer: {
    readonly id: string;
    readonly name: string;
    readonly phone: string | null;
    readonly isRisky: boolean;
    readonly riskReason: string | null;
  };
  readonly reservation: { readonly id: string; readonly code: string } | null;
  readonly coverKind: "kasko" | "own_cover";
  readonly coverDeductible: number;
  readonly personalAccident: boolean;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly pickupPlace: string;
  readonly returnPlace: string;
  readonly kmLimitMode: "daily" | "total" | "unlimited";
  readonly kmLimit: number | null;
  readonly extraKmPrice: number | null;
  readonly fuelPolicy: "full_to_full" | "prepaid" | "same_level";
  readonly specialTerms: string;
  readonly price: {
    readonly vehicleClass: string;
    readonly days: number;
    readonly tier: string;
    readonly rental: number;
    readonly extras: readonly {
      readonly extra: string;
      readonly name: string;
      readonly qty: number;
      readonly amount: number;
    }[];
  };
  /** What is owed for the rent: after the discount and what the return took off. */
  readonly total: number;
  readonly gross: number;
  readonly discount: JobDiscount | null;
  readonly discountAmount: number;
  readonly cutAmount: number;
  /** Why the discount can no longer change; null when it can. */
  readonly discountStays: string | null;
  readonly isPriceManual: boolean;
  readonly manualReason: string;
  readonly lines: readonly Line[];
  readonly drivers: readonly {
    readonly id: string;
    readonly customer: string;
    readonly name: string;
    readonly role: string;
    readonly id_kind: string;
    readonly id_no: string;
    readonly passport_country: string;
    readonly address: string;
    readonly birth_on: string;
    readonly licence_no: string;
    readonly licence_class: string;
    readonly licence_issued_on: string;
    readonly licence_valid_until: string | null;
    readonly override_reason: string;
  }[];
  readonly money: {
    readonly open: number;
    readonly advance: number;
    /** The rental's own: its rent with what was charged beside it, what was paid and what is left. */
    readonly own: {
      readonly total: number;
      readonly paid: number;
      readonly left: number;
      readonly back: number;
    };
    /** What was charged beside the rent. */
    readonly charges: number;
    /** What the renter owes for something else. */
    readonly older: number;
    readonly held: number;
    readonly depositAsked: number;
    readonly depositMost: number | null;
    readonly deposits: readonly RentalDeposit[];
  };
  readonly charges: readonly {
    readonly id: string;
    readonly kind: string;
    readonly status: string;
    readonly occurredAt: string;
    readonly amount: number;
    readonly note: string;
    readonly open: number;
  }[];
  readonly months: readonly {
    readonly id: string;
    readonly from: string;
    readonly to: string;
    readonly dueOn: string;
    readonly amount: number;
    readonly open: number;
  }[];
  readonly invoices: readonly {
    readonly id: string;
    readonly number: string | null;
    readonly date: string;
    readonly payable: number;
    readonly isFinal: boolean;
  }[];
  readonly notices: readonly {
    readonly id: string;
    readonly kind: string;
    readonly status: string;
    readonly doneAt: string | null;
    readonly reference: string;
  }[];
  readonly companyMissing: readonly string[];
  /** The program's clock as it was read: a handover opens with it. */
  readonly now: string;
};

export type { RentalDeposit, Line, Rental, Slip };
