import { searchText } from "@handijitcom/data";
import type {
  RecordServiceQuery,
  RecordService,
} from "@handijitcom/engine-kit";

type Clause = { readonly sql: string; readonly params: string[] };

/** The filter a list's search goes in as. */
const TEXT = "text";

/** Whether a column has the word a `?` is bound to, at the start of one of its own. */
const has = (column: string): string => `(' ' || ${column}) LIKE ?`;
/** The accounts whose contact has the word: read once, not for each row of the list. */
const byAccount = (column: string): string => `${column} IN (
  SELECT sa.id FROM party_account sa JOIN party_contact sc ON sc.id = sa.contact_id
  WHERE ${has("sc.search")})`;
/** The contracts a vehicle with the word was in. */
const byVehicle = (column: string): string => `${column} IN (
  SELECT sl.contract_id FROM trip_vehicle sv JOIN trip_rental_line sl ON sl.vehicle_id = sv.id
  WHERE sl.deleted_at IS NULL AND ${has("sv.search")})`;

/**
 * The search of a long list whose words stand in other tables: every word in one of the `parts`,
 * each an SQL test of one word. The texts are not joined row by row, which a hundred thousand rows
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
      const words = searchText((value as readonly string[]).join(" "))
        .split(" ")
        .filter((word) => word !== "");
      return {
        sql: words.map(() => `(${parts.join(" OR ")})`).join(" AND "),
        params: words.flatMap((word) => parts.map(() => `% ${word}%`)),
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

export { byAccount, byVehicle, has, searchIn };
