import { MARK_KINDS } from "@handijitcom/domain-vehicle";
import { z } from "zod";

/** The operations' inputs: a record's id, a day, an amount in kuruş. */
const id = z.string().min(1, "Seçin.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih yazın.");
const kurus = z
  .number()
  .int()
  .min(1, "Tutar sıfırdan büyük olmalı.")
  .max(100_000_000_000);
/** A moment on the company's wall clock. */
const wallTime = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/, "Gün ve saati yazın.");
/** A moment of the wall clock as UTC: Turkey keeps one offset all year. */
const instantOf = (at: string): string =>
  new Date(`${at}:00+03:00`).toISOString();
const km = z.number().int().min(0).max(5_000_000);
/** A damage or paint mark, as the sketch gives it. */
const damageMark = z.object({
  id: id.nullable().default(null),
  version: z.number().int().optional(),
  partCode: z.string().min(1, "Parçayı seçin."),
  kind: z.enum(MARK_KINDS, { error: "Hasarı ya da boya durumunu seçin." }),
  size: z.string().nullable().optional(),
  point: z
    .object({ view: z.string(), x: z.number(), y: z.number() })
    .nullable()
    .optional(),
  thicknessUm: z.number().int().nullable().optional(),
  note: z.string().max(500).optional(),
});

/**
 * The questions answered with yes ("Kasada bu kadar para yok, yine de yazılsın mı?"): the words the
 * till's refusals carried in `details.accept`, handed to it as they came.
 */
const accept = z.array(z.string().min(1).max(60)).max(10).default([]);

/** An operation that asks for nothing. */
const nothing = z.object({}).optional();
/** Why something was done, asked for and never required. */
const NO_REASON = "Belirtilmedi";
const reason = z
  .string()
  .trim()
  .max(300)
  .default("")
  .transform((given) => (given === "" ? NO_REASON : given));

export {
  accept,
  damageMark,
  day,
  id,
  instantOf,
  km,
  kurus,
  nothing,
  NO_REASON,
  reason,
  wallTime,
};
