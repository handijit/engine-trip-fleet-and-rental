import type { FilterValues } from "@handijitcom/report";

type Option = { readonly value: string; readonly label: string };

/** A choice column in the user's words. */
const words = (column: string, options: readonly Option[]): string =>
  `CASE ${column} ${options
    .map(({ value, label }) => `WHEN '${value}' THEN '${label}'`)
    .join(" ")} ELSE '' END`;
/** The filter's choices over such a column. */
const choices = (options: readonly Option[]): Option[] =>
  options.map(({ label }) => ({ value: label, label }));

const TITLE = "TRIM(p.make || ' ' || p.model)";
/** A vehicle's card beside a table `t` that has its `object_id`. */
const CARD = `JOIN asset_object o ON o.id = t.object_id
  JOIN vehicle_profile p ON p.object_id = t.object_id AND p.deleted_at IS NULL`;

/** A list as SQL's own (`'a', 'b'`). */
const quoted = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

/**
 * What a report reads once for a request: its source is asked more than once (rows, groups, totals),
 * and the plan hands each of them the same `values`.
 */
const oncePerRequest = <T>(
  read: (values: FilterValues) => T
): ((values: FilterValues) => T) => {
  const known = new WeakMap<FilterValues, { readonly answer: T }>();
  return (values) => {
    const kept = known.get(values) ?? { answer: read(values) };
    known.set(values, kept);
    return kept.answer;
  };
};

export { CARD, choices, oncePerRequest, quoted, TITLE, words };
