import type { DataContext } from "@handijitcom/data/sqlite";

/**
 * What a merge writes about itself, and the ledger's matches: compared by their balances instead.
 * A full-text index's own pages (`_fts`) differ by how often a row was written; the text it is made
 * of is compared as a column, and what it finds by searching.
 */
const APART =
  /_fts(_|$)|^(data_|sqlite_|party_allocation$|party_movement$|party_balance$|party_open_item$)/;

/**
 * Every live row of every table but its version and its stamps, a movement by what it says of whom:
 * two readings are equal when each row is of the same card with the same values.
 */
const everyRow = (db: DataContext["db"]): Record<string, string[]> => {
  const tables = (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
      )
      .all() as { name: string }[]
  )
    .map(({ name }) => name)
    .filter((name) => !APART.test(name));
  const rows = (sql: string, dropped: readonly string[]): string[] =>
    (db.prepare(sql).all() as Record<string, unknown>[])
      .filter((row) => (row["deleted_at"] ?? null) === null)
      .map((row) =>
        JSON.stringify(
          Object.fromEntries(
            Object.entries(row).filter(([name]) => !dropped.includes(name))
          )
        )
      )
      .sort();
  return {
    ...Object.fromEntries(
      tables.map((name) => [
        name,
        rows(`SELECT * FROM "${name}"`, ["version", "updated_at"]),
      ])
    ),
    // A joined movement written again is reversed first: the two sides grow, what is owed does not.
    owed: rows(
      "SELECT account_id, currency, debit - credit AS balance FROM party_balance",
      []
    ),
    open: rows("SELECT * FROM party_open_item", ["movement_id"]),
    movements: rows(
      `SELECT account_id, date, kind, side, amount, source_type, source_id, reference
       FROM party_movement WHERE reversal_of IS NULL AND reversed_by IS NULL`,
      []
    ),
  };
};

export { everyRow };
