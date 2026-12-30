import {
  askedDeposit,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { depositBasis, isUnderRegulation } from "../contracts";
import type { ContractRow, Contracts } from "../contracts";
import { money } from "../money";
import type { TripWorld } from "../world";
import { classOf } from "./plan";

const KINDS: Readonly<Record<string, string>> = {
  cash: "nakit",
  card_hold: "kart provizyonu",
  transfer: "havale",
};

/** The deposit a contract asks for: its vehicle's class's, a consumer's within the regulation. */
const depositAskedOf = (
  world: TripWorld,
  contracts: Contracts,
  contract: ContractRow
): number => {
  const [line] = contracts.linesOf(contract.id);
  const vehicle = world
    .record(VEHICLE.id)
    .get((line as { vehicle_id: string }).vehicle_id);
  return askedDeposit({
    ...depositBasis(contract),
    isRegulated: isUnderRegulation(contract),
    asked: (classOf(world, vehicle?.["vehicle_class"] as string)[
      "deposit_amount"
    ] ?? 0) as number,
  });
};

/** A deposit as every paper of a rental says it: what was taken, or what will be. */
const depositText = (
  asked: number,
  taken: readonly { readonly amount: number; readonly kind: string }[] = []
): string => {
  if (taken.length > 0)
    return taken
      .map(({ amount, kind }) => `${money(amount)} (${KINDS[kind] as string})`)
      .join(", ");
  return asked === 0 ? "yok" : `${money(asked)}, teslimde alınacak`;
};

export { depositAskedOf, depositText };
