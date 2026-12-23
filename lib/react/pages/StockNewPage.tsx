import { todayIso } from "@handijitcom/app-kit";
import {
  PatternState,
  useNavigation,
  Wizard,
  useOnScreen,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  createRecordClient,
  RecordRefusal,
  rowOf,
} from "@handijitcom/app-kit/records";
import {
  STOCK_VEHICLE,
  stockStepsOf,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { FieldMap } from "@handijitcom/engine-kit";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { isBlank, missingOf, RecordFields } from "../parts/fields";
import type { Errors, Values } from "../parts/fields";
import { useLanding } from "../kit";
import type { Route } from "../routes";

/** Whether a field must be filled: the card's own, and what its ownership asks for. */
const isNeeded = (name: string, ownership: unknown): boolean =>
  ((STOCK_VEHICLE.fields as FieldMap)[name] as { required?: boolean })
    .required === true ||
  (ownership === "consignment"
    ? ["consignor", "consignor_price"].includes(name)
    : name === "purchase_price");

const StockForm = ({
  initial,
  displays,
}: {
  readonly initial: Values;
  readonly displays: Errors;
}): ReactElement => {
  const { client } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const isHere = useOnScreen();
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [index, setIndex] = useState(0);
  const ownership = values["ownership"];
  const steps = stockStepsOf(ownership as string);
  const save = async (): Promise<void> => {
    const known = new Set([
      "is_foreign_plate",
      "appraisal",
      ...steps.flatMap((step) => step.fields),
    ]);
    try {
      const row = rowOf(
        await createRecordClient(STOCK_VEHICLE, client.answer).save({
          // What was typed for another kind of ownership is not this vehicle's.
          ...Object.fromEntries(
            Object.entries(values).filter(([name]) => known.has(name))
          ),
        } as never)
      );
      toast.success(`${String(row["plate"])} stoğa girdi.`, {
        description: "Fotoğraf ve ruhsatını Belgeler sekmesine ekleyin.",
      });
      land({ view: "stock-vehicle", id: row.id, tab: "files" }, "replace");
    } catch (cause) {
      if (!(cause instanceof RecordRefusal)) throw cause;
      const found: Errors = Object.fromEntries(
        cause.fields.map(({ field, message }) => [
          field.split(".")[0] as string,
          message,
        ])
      );
      setErrors(found);
      const at = steps.findIndex(({ fields }) =>
        fields.some((field) => found[field] !== undefined)
      );
      if (at < 0 || !isHere()) throw cause;
      setIndex(at);
    }
  };
  return (
    <Wizard
      title="Araç al"
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel="Stoğa al"
      isDirty={Object.entries(values).some(
        ([name, value]) => !isBlank(value) && value !== initial[name]
      )}
      onCancel={() =>
        navigation.navigate(
          typeof initial["appraisal"] === "string"
            ? { view: "appraisal", id: initial["appraisal"] }
            : { view: "stock" }
        )
      }
      onFinish={save}
      testId="stock-new"
      steps={steps.map(({ id, label, fields }) => {
        const required = fields.filter((name) => isNeeded(name, ownership));
        return {
          id,
          label,
          validate: () => {
            const missing = missingOf(required, values);
            setErrors(missing);
            return Object.keys(missing).length === 0
              ? null
              : "İşaretli alanları doldurun.";
          },
          render: () => (
            <RecordFields
              record={STOCK_VEHICLE}
              names={fields}
              values={values}
              errors={errors}
              displays={displays}
              required={required}
              onChange={(changed, name) => {
                setValues(changed);
                setErrors({ ...errors, [name]: undefined });
              }}
            />
          ),
        };
      })}
    />
  );
};

/** Araç al: the vehicle, whose it is, what it cost; its photos and papers wait on its page. */
const StockNewPage = ({
  appraisal,
}: {
  /** The appraisal it is bought by: the vehicle, its seller and the offer come from there. */
  readonly appraisal?: string;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      appraisal === undefined
        ? Promise.resolve({})
        : call<Values>("stock.appraisal:get", appraisal),
    [appraisal]
  );
  const row: Values | null = load.data;
  const fresh = { ownership: "own", acquired_on: todayIso() };
  return (
    <PatternState
      isLoading={row === null && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {row !== null && (
        <StockForm
          initial={
            appraisal === undefined
              ? fresh
              : {
                  ...fresh,
                  appraisal,
                  ...Object.fromEntries(
                    [
                      "plate",
                      "vin",
                      "make",
                      "model",
                      "model_year",
                      "km",
                      "body",
                    ].map((name) => [name, row[name] ?? null])
                  ),
                  purchase_price: row["offered_price"] ?? null,
                  seller: row["customer"] ?? null,
                }
          }
          displays={{ seller: row["customer_name"] as string | undefined }}
        />
      )}
    </PatternState>
  );
};

export { StockNewPage };
