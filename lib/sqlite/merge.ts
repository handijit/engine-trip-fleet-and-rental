import type { Row, TableDefinition } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import { TRIP_TABLE } from "./schema";

/** A package's face that moves what it keeps about a merged card (ORTAK section 17). */
type SubjectMover = {
  readonly moveSubject: (type: string, from: string, to: string) => unknown;
};

/** A ledger package's face that moves an account's entries to the account that stays. */
type AccountMover = {
  readonly movePartyAccount: (from: never, to: never) => unknown;
};

/** What a merge of two cards moves. */
type CardMovers = {
  /** Every package with a `moveSubject`, the follow-ups among them. */
  readonly subjects: readonly SubjectMover[];
  /** The packages that keep money by account. */
  readonly accounts: readonly AccountMover[];
};

/** Moves every package's rows of one card's record (`party.contact`, `party.account`, the engine's own). */
type CardMove = (type: string, from: string, to: string) => void;

/**
 * The one place a merge calls the packages from. The movers are read on every call: the party
 * store is made first and the packages over it. A package whose tables are in the chain and whose
 * face is missing here fails the merge test (`auditPartyMerge`).
 */
const createCardMove =
  (movers: () => CardMovers): CardMove =>
  (type, from, to) => {
    const { subjects, accounts } = movers();
    if (type === "party.account")
      for (const mover of accounts)
        mover.movePartyAccount(from as never, to as never);
    for (const mover of subjects) mover.moveSubject(type, from, to);
  };

/** A column naming another table's records. */
type Reference = { readonly table: string; readonly column: string };

/** The columns of these tables that name `target`'s records, by their foreign keys. */
const referencesTo = (
  tables: readonly TableDefinition[],
  target: string
): readonly Reference[] =>
  tables.flatMap((table) =>
    Object.entries(table.columns).flatMap(([column, { references }]) =>
      references === target ? [{ table: table.name, column }] : []
    )
  );

/** The engine's own mover: its rows name the record that stays, each in the journal. */
const moveReferences = (
  data: DataContext,
  references: readonly Reference[],
  from: string,
  to: string
): void => {
  for (const { table, column } of references) {
    const rows = data.db
      .prepare(`SELECT id FROM ${table} WHERE ${column} = ?`)
      .all(from) as { id: string }[];
    for (const { id } of rows) {
      data.db
        .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
        .run(to, id);
      data.journal.append({
        table,
        rowId: id,
        op: "update",
        version: null,
        changes: { [column]: [from, to] },
        reason: null,
      });
    }
  }
};

/** The columns of `trip_customer` that belong together: an identity, a licence. */
const CUSTOMER_PARTS = [
  ["id_no", "id_kind", "passport_country"],
  ["licence_no", "licence_class", "licence_issued_on", "licence_valid_until"],
] as const;

/**
 * Two customers' own rows become one: the card is risky when either was, with both reasons, and
 * an identity or a licence the one that stays lacks comes whole from the other.
 */
const foldCustomer = (data: DataContext, from: string, to: string): void => {
  const store = createStore(data, TRIP_TABLE.customer);
  const rowOf = (accountId: string): Row | undefined =>
    store.list({ where: "account_id = ?", params: [accountId] })[0];
  const goes = rowOf(from);
  const stays = rowOf(to);
  if (goes === undefined || stays === undefined) return;
  const reasons = [stays["risk_reason"], goes["risk_reason"]].filter(
    (reason, index, all) => reason !== "" && all.indexOf(reason) === index
  );
  store.remove(goes["id"] as string, goes["version"] as number);
  store.update(stays["id"] as string, stays["version"] as number, {
    risky: stays["risky"] === 1 || goes["risky"] === 1,
    risk_reason: reasons.join(" · "),
    ...Object.fromEntries(
      CUSTOMER_PARTS.flatMap((part) => {
        const source = stays[part[0]] === "" ? goes : stays;
        return part.map((column) => [column, source[column]]);
      })
    ),
  });
};

/** A person written twice on a contract is one driver: the row of the card that stays. */
const foldDrivers = (data: DataContext, from: string, to: string): void => {
  const store = createStore(data, TRIP_TABLE.rental_driver);
  for (const row of store.list({
    where: `contact_id = ? AND EXISTS (SELECT 1 FROM trip_rental_driver k
      WHERE k.contract_id = trip_rental_driver.contract_id AND k.contact_id = ?
        AND k.deleted_at IS NULL)`,
    params: [from, to],
  }))
    store.remove(row["id"] as string, row["version"] as number);
};

/** A partner written twice on a vehicle is one partner with both shares. */
const foldShares = (data: DataContext, from: string, to: string): void => {
  const store = createStore(data, TRIP_TABLE.stock_share);
  for (const goes of store.list({
    where: "account_id = ?",
    params: [from],
  })) {
    const [stays] = store.list({
      where: "account_id = ? AND stock_vehicle_id = ?",
      params: [to, goes["stock_vehicle_id"] as string],
    });
    if (stays === undefined) continue;
    store.remove(goes["id"] as string, goes["version"] as number);
    store.update(stays["id"] as string, stays["version"] as number, {
      share_pct: (stays["share_pct"] as number) + (goes["share_pct"] as number),
      invested: (stays["invested"] as number) + (goes["invested"] as number),
    });
  }
};

export type { CardMove, CardMovers };
export {
  createCardMove,
  foldCustomer,
  foldDrivers,
  foldShares,
  moveReferences,
  referencesTo,
};
