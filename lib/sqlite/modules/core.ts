import { VAT_RATE_MAX, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { documentChoiceOps } from "@handijitcom/doc-template/sqlite";
import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { checkSeasons } from "@handijitcom/domain-pricing";
import {
  MIN_CONSUMER_GRACE_MINUTES,
  unknownMarks,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { TripWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const whole = (min: number, max: number): z.ZodType =>
  z
    .number()
    .int()
    .min(min, `En az ${String(min)} olmalı.`)
    .max(max, `En çok ${max.toLocaleString("tr")} olabilir.`);

const seasons = z
  .array(
    z.object({
      code: z.string().min(1).max(40),
      name: z.string().trim().max(60),
      from: z.string(),
      to: z.string(),
    })
  )
  .max(20)
  .superRefine((list, context) => {
    // The package names a season by its name; the code stays what the prices know it by.
    const issues = checkSeasons(
      list.map(({ name, from, to }) => ({ season: name, from, to }))
    );
    for (const { field, message } of issues)
      context.addIssue({
        code: "custom",
        path: field
          .replace(/^seasons\./, "")
          .replace(/season$/, "name")
          .split("."),
        message,
      });
  });

/** The rule of a setting's value, by its key; the defaults keep to theirs. */
const SCHEMAS: Readonly<Partial<Record<string, z.ZodType>>> = {
  [VAT_RATE_SETTING]: whole(0, VAT_RATE_MAX),
  "company.licenceNo": z.string().trim().max(40),
  "company.mersisNo": z
    .string()
    .trim()
    .regex(/^(\d{16})?$/, "MERSİS no 16 hanedir."),
  "company.roadsidePhone": z.string().trim().max(40),
  "vehicles.docWarnDays": whole(1, 365),
  "rental.graceMinutes": whole(MIN_CONSUMER_GRACE_MINUTES, 1_440),
  "rental.prepMinutes": whole(0, 1_440),
  "rental.dailyKmLimit": whole(0, 10_000),
  "rental.tankLitres": whole(1, 1_000),
  "rental.fuelPrice": whole(0, 100_000_000),
  "rental.checklist": z
    .array(z.string().trim().min(1, "Maddenin adını yazın.").max(80))
    .max(20, "En çok 20 madde olabilir."),
  "upkeep.intervalMonths": whole(1, 120),
  "upkeep.intervalKm": whole(100, 1_000_000),
  "rates.seasons": seasons,
  "stock.agingDays": whole(1, 3_650),
  "stock.listingText": z
    .string()
    .trim()
    .min(1, "İlan metni boş kalmaz.")
    .max(4_000)
    .superRefine((text, context) => {
      const [unknown] = unknownMarks(text);
      if (unknown !== undefined)
        context.addIssue({
          code: "custom",
          message: `{${unknown}} diye bir alan yok; listedeki alanları kullanın.`,
        });
    }),
};
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : SCHEMAS[key];

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  hooks,
  operations,
  outputs,
  program,
  settings,
}: TripWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
  }),
  ...operationTable(operations, "core", {
    // app-kit's `DOCUMENT_CHOICE_CHANNELS`: Ayarlar › Belge seçenekleri asks by these names.
    "core.document.choices": operation({
      input: z.unknown(),
      run: documentChoiceOps(outputs).get,
    }),
    "core.document.choices.save": operation({
      input: z.unknown(),
      undo: "Belge seçenekleri değişti",
      run: documentChoiceOps(outputs).save,
    }),
    // A paper only looked at follows its record; `outputs.keep` keeps the one handed out.
    "outputs.render": operation({
      input: outputItem,
      run: (item) => outputs.render(item, { keep: false }),
    }),
    "outputs.keep": operation({
      input: z.object({
        items: z.array(outputItem).min(1).max(500),
        by: z.enum(["print", "pdf"]).default("print"),
      }),
      write: true,
      run: ({ items, by }) => {
        for (const { output, record } of items)
          for (const tell of hooks.handedOut) tell({ output, record, by });
        outputs.merge(items);
      },
    }),
    "outputs.merge": operation({
      input: z.object({ items: z.array(outputItem).min(1) }),
      run: ({ items }) => outputs.merge(items, { keep: false }),
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
