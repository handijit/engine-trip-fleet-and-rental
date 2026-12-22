import { todayIso } from "@handijitcom/app-kit";
import { useNavigation, Wizard } from "@handijitcom/app-kit/react";
import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import {
  createRecordClient,
  RecordField,
  RecordRefusal,
  recordTerms,
  rowOf,
  spanOf,
} from "@handijitcom/app-kit/records";
import {
  CUSTOMER,
  STOCK_VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { FormGrid, FormGridItem, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { Route } from "../routes";

type Values = Readonly<Record<string, unknown>>;

const OWNERSHIP_FIELDS: Readonly<Record<string, readonly string[]>> = {
  own: [],
  partnership: ["shares"],
  consignment: [
    "consignor",
    "consignor_price",
    "commission",
    "consigned_until",
    "registration_no",
    "owner_statement",
  ],
};

/** What each step asks; a consigned vehicle is not bought. */
const stepsOf = (ownership: string) => [
  {
    id: "vehicle",
    label: "Araç bilgisi",
    fields: ["plate", "vin", "make", "model", "model_year", "km", "body"],
  },
  {
    id: "ownership",
    label: "Sahiplik",
    fields: [
      "ownership",
      "acquired_on",
      ...(OWNERSHIP_FIELDS[ownership] ?? []),
    ],
  },
  {
    id: "price",
    label:
      ownership === "consignment" ? "Satış fiyatı" : "Alış ve satış fiyatı",
    fields: [
      ...(ownership === "consignment"
        ? []
        : ["purchase_price", "purchase_document", "seller"]),
      "list_price",
      "min_price",
      "location",
    ],
  },
];

const FIELDS = STOCK_VEHICLE.fields;
type FieldName = keyof typeof FIELDS;

/** Araç al: the vehicle, whose it is, what it cost; its photos and papers wait on its page. */
const StockNewPage = (): ReactElement => {
  const { client, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [values, setValues] = useState<Values>({
    ownership: "own",
    acquired_on: todayIso(),
  });
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [index, setIndex] = useState(0);
  const steps = stepsOf(values["ownership"] as string);
  const terms = recordTerms(STOCK_VEHICLE, term);
  const optionsOf = async (_record: string, search: string) => {
    const page = await createRecordClient(CUSTOMER, client.answer).list({
      search,
      limit: 50,
    });
    return (page.rows ?? []).map((row) => ({
      value: row.id,
      label: String(row["name"]),
    }));
  };
  const save = async (): Promise<void> => {
    const known = new Set([
      "is_foreign_plate",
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
      navigation.replace({
        view: "stock-vehicle",
        id: row.id,
        tab: "files",
      });
    } catch (cause) {
      if (!(cause instanceof RecordRefusal)) throw cause;
      const found = Object.fromEntries(
        cause.fields.map(({ field, message }) => [
          field.split(".")[0] as string,
          message,
        ])
      );
      setErrors(found);
      const at = steps.findIndex(({ fields }) =>
        fields.some((field) => found[field] !== undefined)
      );
      if (at < 0) throw new Error(sayError(cause), { cause });
      setIndex(at);
    }
  };
  return (
    <Wizard
      title="Araç al"
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel="Stoğa al"
      isDirty={Object.keys(values).length > 2}
      onCancel={() => navigation.navigate({ view: "stock" })}
      onFinish={save}
      testId="stock-new"
      steps={steps.map(({ id, label, fields }) => ({
        id,
        label,
        validate: () => {
          const missing = Object.fromEntries(
            fields
              .filter((name) => {
                const value = values[name];
                return (
                  isNeeded(name, values["ownership"] as string) &&
                  (value === undefined || value === null || value === "")
                );
              })
              .map((name) => [name, "Bu alan boş kalmaz."])
          );
          setErrors(missing);
          return Object.keys(missing).length === 0
            ? null
            : "İşaretli alanları doldurun.";
        },
        render: () => (
          <FormGrid>
            {fields.map((name) => (
              <FormGridItem key={name} span={spanOf(FIELDS[name as FieldName])}>
                <RecordField
                  name={name}
                  field={
                    {
                      ...FIELDS[name as FieldName],
                      required: isNeeded(name, values["ownership"] as string),
                    } as never
                  }
                  label={terms.label(FIELDS[name as FieldName].label)}
                  value={values[name] ?? null}
                  onChange={(value) => {
                    setValues({ ...values, [name]: value });
                    setErrors({ ...errors, [name]: "" });
                  }}
                  {...(errors[name] ? { error: errors[name] } : {})}
                  resolve={terms.label}
                  options={optionsOf}
                />
              </FormGridItem>
            ))}
          </FormGrid>
        ),
      }))}
    />
  );
};

/** Whether a field must be filled: the card's own, and what its ownership asks for. */
const isNeeded = (name: string, ownership: string): boolean =>
  ("required" in FIELDS[name as FieldName] &&
    (FIELDS[name as FieldName] as { required?: boolean }).required === true) ||
  (ownership === "consignment"
    ? ["consignor", "consignor_price"].includes(name)
    : name === "purchase_price");

export { StockNewPage };
