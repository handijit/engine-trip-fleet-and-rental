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

export { CARD, choices, quoted, TITLE, words };
