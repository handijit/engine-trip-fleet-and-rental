import { searchWords } from "@handijitcom/data";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { allOf, hasWord, searchOver } from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";
import type {
  RecordServiceQuery,
  RecordService,
} from "@handijitcom/engine-kit";

/** The limit of a list read whole inside the engine: no row may be missing from a count or a search. */
const EVERY_ROW = 1_000_000;

/** The filter a list's search goes in as. */
const TEXT = "text";

/** The accounts whose contact has the word: read once, not for each row of the list. */
const byAccount = (column: string): string => `${column} IN (
  SELECT sa.id FROM party_account sa JOIN party_contact sc ON sc.id = sa.contact_id
  WHERE ${hasWord("sc.search")})`;
/** The vehicles with the word in their plate, make or model. */
const byVehicle = (column: string): string =>
  `${column} IN (SELECT sv.id FROM trip_vehicle sv WHERE ${hasWord("sv.search")})`;
/**
 * A contract `t` with the word in its code, its renter, its vehicle or one it had before a swap. The
 * few renters, vehicles and swaps are found first; the contracts are then told out of one index.
 */
const CONTRACT_HAS = `${byVehicle("t.vehicle_id")} OR ${byAccount("t.account_id")} OR ${hasWord("t.search")}
  OR t.id IN (SELECT sl.contract_id FROM trip_rental_line sw
    CROSS JOIN trip_rental_line sl ON sl.contract_id = sw.contract_id
    WHERE sw.swapped_from_id IS NOT NULL AND sl.deleted_at IS NULL AND ${byVehicle("sl.vehicle_id")})`;

/**
 * The charges' own texts with the word. A gate's name stands in thousands of rows: each text is
 * looked at once, by a step along the index from one to the next.
 */
const CHARGE_TEXTS = `WITH RECURSIVE texts (search) AS (
    SELECT MIN(search) FROM trip_chargeback WHERE deleted_at IS NULL AND search <> ''
    UNION ALL
    SELECT (SELECT MIN(n.search) FROM trip_chargeback n
      WHERE n.deleted_at IS NULL AND n.search <> '' AND n.search > texts.search)
    FROM texts WHERE texts.search IS NOT NULL)
  SELECT search FROM texts WHERE ${hasWord("search")}`;
const CHARGE_TEXT = `t.search IN (${CHARGE_TEXTS})`;

/** The newest contracts with every word: read from the newest on until there are enough. */
const newestContracts = (
  db: SqlConnection,
  text: string,
  limit: number
): readonly string[] => {
  const { sql, params } = allOf([
    { sql: "t.deleted_at IS NULL", params: [] },
    searchOver([CONTRACT_HAS], text),
  ]);
  return (
    db
      .prepare(
        `SELECT t.id AS id FROM trip_rental_contract t WHERE ${sql}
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
      searchOver(parts, (value as readonly string[]).join(" ")),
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

const VEHICLE_HAS = byVehicle("t.vehicle_id");
/** The lines of the rentals whose code has the word. */
const CODE_LINES = `SELECT sl.id FROM trip_rental_contract sk
  CROSS JOIN trip_rental_line sl ON sl.contract_id = sk.id
  WHERE sk.deleted_at IS NULL AND ${hasWord("sk.search")}`;
/** The lines rented to the cards of a condition, out of two indexes alone: a name may have thousands. */
const linesOf = (cards: string): string => `SELECT sl.id FROM party_account sa
  CROSS JOIN party_contact sc ON sc.id = sa.contact_id
  CROSS JOIN trip_rental_contract sk ON sk.account_id = sa.id
  CROSS JOIN trip_rental_line sl ON sl.contract_id = sk.id
  WHERE sk.deleted_at IS NULL AND ${cards}`;
const CARD_HAS = hasWord("sc.search");
/** The filter of a search whose every word is the renter's. */
const RENTER = "renter";

/** The search of the road's charges by the vehicle, their own text, the rental's code and its renter. */
const chargeSearch = (db: SqlConnection): ReturnType<typeof searchIn> => {
  // The few vehicles first, then the texts, then the rentals: a row stops at the first that has it.
  const everywhere = searchIn([
    VEHICLE_HAS,
    CHARGE_TEXT,
    `t.line_id IN (${CODE_LINES} UNION ALL ${linesOf(CARD_HAS)})`,
  ]);
  /** Whether a word stands in a plate, a text or a code: none of a renter's name does, mostly. */
  const isElsewhere = (word: string): boolean => {
    const { sql, params } = searchOver(
      [
        `EXISTS (SELECT 1 FROM trip_vehicle sv WHERE ${hasWord("sv.search")})
         OR EXISTS (SELECT 1 FROM trip_rental_contract sk WHERE sk.deleted_at IS NULL AND ${hasWord("sk.search")})
         OR EXISTS (${CHARGE_TEXTS})`,
      ],
      word
    );
    return (
      sql !== "" &&
      (db.prepare(`SELECT ${sql} AS found`).get(...params) as { found: number })
        .found === 1
    );
  };
  return {
    filter: {
      ...everywhere.filter,
      [RENTER]: (value) => {
        const card = searchOver(
          [CARD_HAS],
          (value as readonly string[]).join(" ")
        );
        return {
          // `+`: read from the newest row on, not line by line of a name that has thousands.
          sql: `+t.line_id IN (${linesOf(`(${card.sql})`)})`,
          params: card.params,
        };
      },
    },
    list: (list) => {
      const searched = everywhere.list(list);
      return ({ search, filters, ...query }: RecordServiceQuery) => {
        const words = searchWords(search);
        // The renter's rentals are then found once for all the words, not once for each.
        return words.length > 0 &&
          !/\d/.test(search) &&
          !words.some(isElsewhere)
          ? list({
              ...query,
              search: "",
              filters: { ...filters, [RENTER]: [search] },
            })
          : searched({ ...query, search, filters });
      };
    },
  };
};

export { chargeSearch, CONTRACT_HAS, EVERY_ROW, newestContracts, searchIn };
