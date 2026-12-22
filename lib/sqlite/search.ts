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
/**
 * The contracts with the word in their code, their renter or a vehicle they had: gathered as ids, so
 * that no contract is read which does not have it. `CROSS JOIN` keeps the order written: from the few
 * renters and vehicles to their contracts, never from every contract.
 */
const byContract = (column: string): string => `${column} IN (
  SELECT sk.id FROM trip_rental_contract sk WHERE sk.deleted_at IS NULL AND ${has("sk.search")}
  UNION ALL SELECT sk.id FROM party_account sa CROSS JOIN party_contact sc ON sc.id = sa.contact_id
    CROSS JOIN trip_rental_contract sk ON sk.account_id = sa.id WHERE ${has("sc.search")}
  UNION ALL SELECT sl.contract_id FROM trip_vehicle sv CROSS JOIN trip_rental_line sl
    ON sl.vehicle_id = sv.id WHERE sl.deleted_at IS NULL AND ${has("sv.search")})`;

/** A contract with the word in its code, its renter or a vehicle it had, told on the contract. */
const CONTRACT_HAS = `(${has("t.search")} OR ${byAccount("t.account_id")} OR t.id IN (
  SELECT sl.contract_id FROM trip_vehicle sv CROSS JOIN trip_rental_line sl ON sl.vehicle_id = sv.id
  WHERE sl.deleted_at IS NULL AND ${has("sv.search")}))`;

/**
 * The newest contracts with every word: read from the newest on until there are enough, where
 * `byContract` gathers all that have them (a renter's name may stand on tens of thousands).
 */
const newestContracts = (
  db: SqlConnection,
  text: string,
  limit: number
): readonly string[] => {
  const words = wordsOf(text);
  return (
    db
      .prepare(
        `SELECT t.id AS id FROM trip_rental_contract t WHERE ${["t.deleted_at IS NULL", ...words.map(() => CONTRACT_HAS)].join(" AND ")}
         ORDER BY t.starts_at DESC LIMIT ?`
      )
      .all(
        ...words.flatMap((word) =>
          Array.from({ length: 3 }, () => `% ${word}%`)
        ),
        limit
      ) as { id: string }[]
  ).map(({ id }) => id);
};

/**
 * The search of a long list whose words stand in other tables: every word in one of the `parts`,
 * each an SQL test of one word, which its every `?` is bound to. The texts are not joined row by row, which a hundred thousand rows
 * feel at every key.
 */
const searchIn = (
  parts: readonly string[]
): {
  readonly filter: Readonly<Record<string, (value: unknown) => Clause>>;
  readonly list: (list: RecordService["list"]) => RecordService["list"];
} => ({
  filter: {
    [TEXT]: (value: unknown) => {
      const words = wordsOf((value as readonly string[]).join(" "));
      return {
        sql: words.map(() => `(${parts.join(" OR ")})`).join(" AND "),
        params: words.flatMap((word) =>
          Array.from(
            { length: parts.join("").split("?").length - 1 },
            () => `% ${word}%`
          )
        ),
      };
    },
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

export { byAccount, byContract, has, newestContracts, searchIn };
