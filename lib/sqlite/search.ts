import { searchText } from "@handijitcom/data";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import type {
  RecordServiceQuery,
  RecordService,
} from "@handijitcom/engine-kit";

/** The words of a search, folded as the search columns are. */
const wordsOf = (text: string): string[] =>
  searchText(text)
    .split(" ")
    .filter((word) => word !== "");

type Clause = { readonly sql: string; readonly params: string[] };

/** The filter a list's search goes in as. */
const TEXT = "text";

/** Whether a column has the word a `?` is bound to, at the start of one of its own. */
const has = (column: string): string => `(' ' || ${column}) LIKE ?`;
/** The accounts whose contact has the word: read once, not for each row of the list. */
const byAccount = (column: string): string => `${column} IN (
  SELECT sa.id FROM party_account sa JOIN party_contact sc ON sc.id = sa.contact_id
  WHERE ${has("sc.search")})`;
/** The vehicles with the word in their plate, make or model. */
const byVehicle = (column: string): string =>
  `${column} IN (SELECT sv.id FROM trip_vehicle sv WHERE ${has("sv.search")})`;
/**
 * A contract `t` with the word in its code, its renter, its vehicle or one it had before a swap. The
 * few renters, vehicles and swaps are found first; the contracts are then told out of one index.
 */
const CONTRACT_HAS = `${byVehicle("t.vehicle_id")} OR ${byAccount("t.account_id")} OR ${has("t.search")}
  OR t.id IN (SELECT sl.contract_id FROM trip_rental_line sw
    CROSS JOIN trip_rental_line sl ON sl.contract_id = sw.contract_id
    WHERE sw.swapped_from_id IS NOT NULL AND sl.deleted_at IS NULL AND ${byVehicle("sl.vehicle_id")})`;

/**
 * A charge `t` with the word in its own text. A gate's name stands in thousands of rows: each text is
 * looked at once, by a step along the index from one to the next.
 */
const CHARGE_TEXT = `t.search IN (WITH RECURSIVE texts (search) AS (
    SELECT MIN(search) FROM trip_chargeback WHERE deleted_at IS NULL AND search <> ''
    UNION ALL
    SELECT (SELECT MIN(n.search) FROM trip_chargeback n
      WHERE n.deleted_at IS NULL AND n.search <> '' AND n.search > texts.search)
    FROM texts WHERE texts.search IS NOT NULL)
  SELECT search FROM texts WHERE ${has("search")})`;

/** A search as the condition of its words, each in one of the `parts`. */
const clauseOf = (text: string, parts: readonly string[]): Clause => {
  const word = `(${parts.join(" OR ")})`;
  const binds = word.split("?").length - 1;
  const words = wordsOf(text);
  return {
    sql: words.length === 0 ? "1" : words.map(() => word).join(" AND "),
    params: words.flatMap((one) =>
      Array.from({ length: binds }, () => `% ${one}%`)
    ),
  };
};

/** The newest contracts with every word: read from the newest on until there are enough. */
const newestContracts = (
  db: SqlConnection,
  text: string,
  limit: number
): readonly string[] => {
  const { sql, params } = clauseOf(text, [CONTRACT_HAS]);
  return (
    db
      .prepare(
        `SELECT t.id AS id FROM trip_rental_contract t WHERE t.deleted_at IS NULL AND ${sql}
         ORDER BY t.starts_at DESC LIMIT ?`
      )
      .all(...params, limit) as { id: string }[]
  ).map(({ id }) => id);
};

/**
 * The search of a long list whose words stand in other tables: every word in one of the `parts`,
 * each an SQL test of one word, which its every `?` is bound to. The texts are not joined row by
 * row, which a hundred thousand rows feel at every key.
 */
const searchIn = (
  parts: readonly string[]
): {
  readonly filter: Readonly<Record<string, (value: unknown) => Clause>>;
  readonly list: (list: RecordService["list"]) => RecordService["list"];
} => ({
  filter: {
    [TEXT]: (value: unknown) =>
      clauseOf((value as readonly string[]).join(" "), parts),
  },
  list:
    (list: RecordService["list"]): RecordService["list"] =>
    ({ search, filters, ...query }: RecordServiceQuery) =>
      list({
        ...query,
        search: "",
        filters: search === "" ? filters : { ...filters, [TEXT]: [search] },
      }),
});

export { CHARGE_TEXT, CONTRACT_HAS, has, newestContracts, searchIn };
