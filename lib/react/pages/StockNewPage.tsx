import { todayIso } from "@handijitcom/app-kit";
import {
  NewRecordPage,
  PatternState,
  useNavigation,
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
  stockFormOf,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { FieldMap } from "@handijitcom/engine-kit";
import { toast } from "@handijitcom/ui";
import type { AcceptedAnswers } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { customerBox } from "../dialogs/customer";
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
  const ownership = values["ownership"];
  const { fields, more } = stockFormOf(ownership as string);
  const required = [...fields, ...more].filter((name) =>
    isNeeded(name, ownership)
  );
  // Who sold it is often new: the card is opened from here.
  const seller = initial["seller"];
  const people = {
    seller: customerBox(
      typeof seller === "string"
        ? { id: seller, name: displays["seller"] ?? "" }
        : null
    ),
    consignor: customerBox(),
  };
  const save = async (yes?: AcceptedAnswers): Promise<void> => {
    const known = new Set([
      "is_foreign_plate",
      "appraisal",
      ...fields,
      ...more,
    ]);
    try {
      const row = rowOf(
        await createRecordClient(STOCK_VEHICLE, client.answer).save({
          // What was typed for another kind of ownership is not this vehicle's.
          ...Object.fromEntries(
            Object.entries(values).filter(([name]) => known.has(name))
          ),
          ...yes,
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
      if (isHere()) setErrors(found);
      throw cause;
    }
  };
  const drawn = (names: readonly string[]): ReactElement => (
    <RecordFields
      record={STOCK_VEHICLE}
      names={names}
      values={values}
      errors={errors}
      displays={displays}
      required={required}
      renderers={people}
      onChange={(changed, name) => {
        setValues(changed);
        setErrors({ ...errors, [name]: undefined });
      }}
    />
  );
  return (
    <NewRecordPage
      title="Araç al"
      saveLabel="Stoğa al"
      isDirty={Object.entries(values).some(
        ([name, value]) => !isBlank(value) && value !== initial[name]
      )}
      validate={() => {
        const missing = missingOf(required, values);
        setErrors(missing);
        return Object.keys(missing).length === 0
          ? null
          : "İşaretli alanları doldurun.";
      }}
      onCancel={() =>
        navigation.navigate(
          typeof initial["appraisal"] === "string"
            ? { view: "appraisal", id: initial["appraisal"] }
            : { view: "stock" }
        )
      }
      hasQuestions
      onSave={save}
      hasMoreProblem={more.some((name) => errors[name] !== undefined)}
      more={drawn(more)}
      testId="stock-new"
    >
      {drawn(fields)}
    </NewRecordPage>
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
