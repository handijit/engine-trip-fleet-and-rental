import type { SourceRef } from "./money-source";
import type { TripWorld } from "./world";

/** A box of a paper: `{ label: "Plaka", value: "34 ABC 123" }`. */
type AboutBox = { readonly label: string; readonly value: string };

/**
 * The vehicle a paper is of. Records of several vehicles have none here: one plate would stand for
 * them all, and the invoice's lines name each.
 */
const vehicleBoxes = (
  { hooks }: Pick<TripWorld, "hooks">,
  refs: readonly SourceRef[]
): readonly AboutBox[] => {
  const vehicles = new Map<string, string>();
  for (const { type, id } of refs) {
    const vehicle = hooks.moneySources.get(type)?.vehicle?.(id) ?? null;
    if (vehicle !== null) vehicles.set(vehicle.plate, vehicle.name);
  }
  const [only] = vehicles;
  return only === undefined || vehicles.size > 1
    ? []
    : [
        { label: "Plaka", value: only[0] },
        { label: "Araç", value: only[1] },
      ];
};

/**
 * Whose a movement of the till is and the records it is of: the debts it closed, else the one it was
 * taken for. Money taken back is still of the debts it had closed. A deposit's money is on nobody's
 * account: the deposit says both.
 */
const movementOf = (
  { data, services }: Pick<TripWorld, "data" | "services">,
  movementId: string
): {
  readonly account: string | null;
  readonly records: readonly SourceRef[];
} => {
  const { partyAccountId, sourceId, sourceType } =
    services.treasury.getMovement(movementId as never);
  const deposit = data.db
    .prepare(
      `SELECT account_id AS account, source_type AS type, source_id AS id FROM trip_deposit
       WHERE treasury_deposit_id = ?`
    )
    .get(sourceId) as (SourceRef & { readonly account: string }) | undefined;
  if (deposit !== undefined) {
    const { account, id, type } = deposit;
    return { account, records: [{ type, id }] };
  }
  const closed = data.db
    .prepare(
      `SELECT DISTINCT d.source_type AS type, d.source_id AS id
       FROM party_movement c
       JOIN party_allocation al ON al.credit_id = c.id AND al.reversal_of IS NULL
         AND (al.reversed_by IS NULL OR c.reversed_by IS NOT NULL)
       JOIN party_movement d ON d.id = al.debit_id
       WHERE c.source_type = 'treasury.movement' AND c.source_id = ?
         AND d.source_id IS NOT NULL`
    )
    .all(movementId) as unknown as SourceRef[];
  return {
    account: partyAccountId,
    records:
      closed.length > 0 || sourceType === null || sourceId === null
        ? closed
        : [{ type: sourceType, id: sourceId }],
  };
};

export { movementOf, vehicleBoxes };
