import type { ObjectId } from "@handijitcom/domain-asset";
import { damageRows } from "@handijitcom/domain-vehicle";
import type {
  DamageComparison,
  DamageMark,
  DamageMoment,
  VehicleBody,
} from "@handijitcom/domain-vehicle";
import {
  daysOfRent,
  extraKm,
  kmAmount,
  missingFuel,
  rentalDays,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { isUnderRegulation, rentBasis } from "../contracts";
import type { ContractRow, Contracts, HandoverRow } from "../contracts";
import { instantOf } from "../input";
import type { TripWorld } from "../world";

/** A difference between the vehicle as it was given and as it came back. */
type Difference = {
  readonly kind: string;
  /** What is different, in the user's words. */
  readonly text: string;
  /** What the contract makes of it; null when the user says the amount. */
  readonly amount: number | null;
};

/** A look at a vehicle, as its marks name it. */
const momentOf = ({
  id,
  at,
}: Pick<HandoverRow, "at" | "id">): DamageMoment => ({
  source: { type: TRIP_RECORD_TYPES.handover, id },
  at: instantOf(at),
});

type Look = { readonly at: string; readonly km: number; readonly fuel: number };
/** A returned rental beside what was given: what was driven, each vehicle and what differs. */
type ReturnComparison = {
  readonly driven: number;
  readonly lateMinutes: number;
  readonly days: number;
  /** The days paid for and not used: of a short rental brought back early. */
  readonly earlyDays: number;
  readonly sides: readonly {
    readonly line: string;
    readonly plate: string;
    readonly body: VehicleBody | null;
    readonly out: Look;
    readonly in: Look;
    readonly damage: Pick<DamageComparison, "added" | "kept">;
  }[];
  readonly differences: readonly Difference[];
  readonly isRegulated: boolean;
};
type Comparison = {
  readonly compare: (contract: ContractRow) => ReturnComparison;
  readonly damageOf: (
    objectId: string,
    out: HandoverRow,
    back: HandoverRow
  ) => DamageComparison;
};

/** What the vehicles were when they were given and when they came back, side by side. */
const createComparison = (
  { cards, services: { cars }, setting }: TripWorld,
  contracts: Contracts
): Comparison => {
  const damageOf: Comparison["damageOf"] = (objectId, out, back) =>
    cars.damage.compare(objectId as ObjectId, momentOf(out), momentOf(back));

  const compare = (contract: ContractRow): ReturnComparison => {
    const lines = contracts.linesOf(contract.id).map((line) => {
      const { objectId } = cards.keysOf(line.vehicle_id);
      const out = contracts.handoverOf(line.id, "out") as HandoverRow;
      const back = contracts.handoverOf(line.id, "in") as HandoverRow;
      const { added, kept } = damageOf(objectId, out, back);
      const { bodyType, plate } = cards.profile(objectId);
      return { line, out, back, added, kept, bodyType, plate };
    });
    const last = lines.at(-1) as (typeof lines)[number];
    const driven = lines.reduce(
      (sum, { out, back }) => sum + back.km - out.km,
      0
    );
    const over = extraKm(
      driven,
      { mode: contract.km_limit_mode, limit: contract.km_limit },
      contract.price.days
    );
    // Each vehicle comes back as full as it left, one changed on the way too.
    const fuel = lines
      .map(({ out, back }) =>
        missingFuel(
          out.fuel_eighths,
          back.fuel_eighths,
          setting("rental.tankLitres")
        )
      )
      .reduce((sum, each) => ({
        eighths: sum.eighths + each.eighths,
        litres: sum.litres + each.litres,
      }));
    const { extraDays, lateMinutes } = contracts.lateOf(
      contract,
      last.line.returned_at as string
    );
    const { rent, days } = rentBasis(contract);
    const litrePrice = setting("rental.fuelPrice");
    const differences: Difference[] = [
      ...(over > 0
        ? [
            {
              kind: "extra_km",
              text: `${over.toLocaleString("tr")} km aşım`,
              amount:
                contract.extra_km_price === null
                  ? null
                  : kmAmount(over, contract.extra_km_price),
            },
          ]
        : []),
      ...(fuel.eighths > 0 && contract.fuel_policy !== "prepaid"
        ? [
            {
              kind: "fuel",
              text: `${String(fuel.eighths)}/8 eksik, yaklaşık ${fuel.litres.toLocaleString("tr")} litre`,
              amount:
                litrePrice === 0 ? null : Math.round(fuel.litres * litrePrice),
            },
          ]
        : []),
      ...(extraDays > 0
        ? [
            {
              kind: "late_return",
              text: `${String(Math.floor(lateMinutes / 60))} saat geç, ${String(extraDays)} ek gün`,
              amount: daysOfRent(rent, days, extraDays),
            },
          ]
        : []),
      ...lines.flatMap(({ added, bodyType, plate }) =>
        damageRows(bodyType, added as DamageMark[]).map((mark) => ({
          kind: "damage",
          text: `${plate} · ${mark.part}: ${mark.kind}`,
          amount: null,
        }))
      ),
      ...(last.back.clean === 1
        ? []
        : [{ kind: "cleaning", text: "Araç kirli döndü", amount: null }]),
    ];
    return {
      driven,
      lateMinutes,
      days: contract.price.days,
      earlyDays:
        contract.kind === "short"
          ? Math.max(
              0,
              contract.price.days -
                rentalDays(
                  contract.starts_at,
                  last.line.returned_at as string,
                  contracts.graceOf()
                )
            )
          : 0,
      sides: lines.map(({ line, out, back, added, kept, plate, bodyType }) => ({
        line: line.id,
        plate,
        body: bodyType,
        out: { at: out.at, km: out.km, fuel: out.fuel_eighths },
        in: { at: back.at, km: back.km, fuel: back.fuel_eighths },
        damage: { added, kept },
      })),
      differences,
      isRegulated: isUnderRegulation(contract),
    };
  };

  return { compare, damageOf };
};

export type { Difference };
export { createComparison, momentOf };
