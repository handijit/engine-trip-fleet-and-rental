import type { SourceRef } from "@handijitcom/engine-trip-fleet-and-rental";
import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";

import type { DiscountCells } from "../parts/discount";

/** A sale as `deals.deal:list` answers it. */
type Deal = Readonly<Record<string, unknown>> &
  DiscountCells & {
    readonly id: string;
    readonly version: number;
    readonly code: string;
    readonly vehicle: string;
    readonly plate: string;
    readonly title: string;
    readonly buyer: string;
    readonly buyer_name: string;
    /** Before the discount, as it is typed. */
    readonly price: number;
    /** After it: what the buyer pays. */
    readonly net: number;
    readonly below_min_reason: string | null;
    readonly payment_way: string;
    readonly credit_bank: string | null;
    readonly credit_amount: number | null;
    readonly credit_status: string | null;
    readonly tradein: string | null;
    readonly tradein_value: number | null;
    readonly notary_on: string | null;
    readonly note: string | null;
    readonly buyer_phone: string | null;
    readonly opened_on: string | null;
    readonly paid: number;
    readonly left: number;
    readonly stage: string;
    readonly delivered_on: string | null;
    readonly km_at_delivery?: number | null;
    readonly handed_items?: string | null;
    readonly cancel_reason: string | null;
  };
/** `deals.detail`. */
type DealDetail = {
  readonly deal: Deal;
  readonly vehicle: {
    readonly id: string;
    readonly plate: string;
    readonly title: string;
    readonly km: number | null;
    readonly ownership: string;
    readonly purchaseDocument: string | null;
    readonly cost: number;
  };
  readonly tradein: {
    readonly id: string;
    readonly code: string;
    readonly title: string;
    readonly plate: string | null;
    readonly stockVehicle: string | null;
  } | null;
  readonly money: {
    /** The down payments; once delivered, what of them closed this sale's debt. */
    readonly advance: number;
    /** Collected after the delivery. */
    /** All that was taken before the delivery and stands. */
    readonly taken: number;
    readonly collected: number;
    readonly tradein: number;
    /** From what the buyer's account already had. */
    readonly credit: number;
    /** Of the down payments and the trade-in, what is not this sale's. */
    readonly elsewhere: number;
    readonly open: number;
    readonly payments: readonly {
      readonly id: string;
      readonly number: string | null;
      readonly date: string;
      readonly method: string;
      readonly amount: number;
      readonly isAdvance: boolean;
    }[];
  };
  /** What is left in parts; of a sale that is given, with what is open of each. */
  readonly installments: readonly {
    readonly dueOn: string;
    readonly amount: number;
    readonly open: number;
    readonly isOverdue: boolean;
  }[];
  readonly missing: readonly string[];
  /** The delivery can be taken back: nothing was built on it since. */
  readonly canTakeBack: boolean;
  /** Why no expert report is asked for; empty when it is. */
  readonly exemption: string;
  readonly invoices: readonly {
    readonly id: string;
    readonly number: string | null;
    readonly date: string;
    readonly payable: number;
    readonly isFinal: boolean;
  }[];
};
/** What the dialogs of a sale are opened with, from its page and from the board. */
type DealFacts = Pick<
  Deal,
  "buyer_name" | "credit_status" | "id" | "notary_on" | "payment_way" | "plate"
>;

const isByCredit = ({ payment_way: way }: Pick<Deal, "payment_way">): boolean =>
  way !== "secure_payment";
const dealSource = (id: string): SourceRef => ({
  type: TRIP_RECORD_TYPES.deal,
  id,
});

export type { Deal, DealDetail, DealFacts };
export { dealSource, isByCredit };
