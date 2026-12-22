import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  createRecordClient,
  RecordField,
  recordTerms,
  spanOf,
} from "@handijitcom/app-kit/records";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { FormGrid, FormGridItem } from "@handijitcom/ui";
import type { FormGridSpan } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

type FieldRenderer = NonNullable<ComponentProps<typeof RecordField>["render"]>;
type Values = Readonly<Record<string, unknown>>;
type Errors = Readonly<Record<string, string | undefined>>;

const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || value === "";

/** What a step still wants, said on its fields; empty when it may go on. */
const missingOf = (names: readonly string[], values: Values): Errors =>
  Object.fromEntries(
    names
      .filter((name) => isBlank(values[name]))
      .map((name) => [name, "Bu alan boş kalmaz."])
  );

/** Some fields of a record in a wizard's step, drawn as the record's own form draws them. */
const RecordFields = ({
  record,
  names,
  values,
  onChange,
  errors = {},
  displays = {},
  required = [],
  renderers = {},
  span,
}: {
  readonly record: RecordDefinition;
  readonly names: readonly string[];
  readonly values: Values;
  readonly onChange: (values: Values, name: string) => void;
  readonly errors?: Errors;
  /** The names of the records a reference opens with, by its field. */
  readonly displays?: Errors;
  /** What this step cannot go on without, beside what the record itself requires. */
  readonly required?: readonly string[];
  /** The program's own editors of some fields. */
  readonly renderers?: Readonly<Record<string, FieldRenderer>>;
  readonly span?: FormGridSpan;
}): ReactElement => {
  const { client, term } = useEngine();
  const terms = recordTerms(record, term);
  const optionsOf = async (of: string, search: string) => {
    const target = ALL_RECORDS.find(
      ({ id }) => id === of
    ) as (typeof ALL_RECORDS)[number];
    const page = await createRecordClient(target, client.answer).list({
      search,
      limit: 50,
    });
    return page.rows.map((row) => ({
      value: row.id,
      label: String(row[target.title]),
    }));
  };
  return (
    <FormGrid>
      {names.map((name) => {
        const field = record.fields[name] as (typeof record.fields)[string];
        const isRequired =
          required.includes(name) ||
          (field as { required?: boolean }).required === true;
        return (
          <FormGridItem key={name} span={span ?? spanOf(field)}>
            <RecordField
              name={name}
              field={{ ...field, required: isRequired } as never}
              label={terms.label(field.label)}
              value={(values[name] ?? null) as never}
              onChange={(value) => onChange({ ...values, [name]: value }, name)}
              {...(displays[name] ? { display: displays[name] } : {})}
              {...(renderers[name] ? { render: renderers[name] } : {})}
              {...(errors[name] ? { error: errors[name] } : {})}
              resolve={terms.label}
              options={optionsOf}
            />
          </FormGridItem>
        );
      })}
    </FormGrid>
  );
};

export type { Errors, FieldRenderer, Values };
export { isBlank, missingOf, RecordFields };
