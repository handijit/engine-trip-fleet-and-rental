import { uniqueKey } from "@handijitcom/data";
import type { Revision, RevisionId } from "@handijitcom/domain-pricing";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import type {
  RecordService,
  RecordServiceRow,
  StoredValue,
} from "@handijitcom/engine-kit";
import {
  DAY_TIERS,
  EXTRA,
  PER_DAY,
  PRICE,
  priceIssues,
  priceLines,
  priceRows,
  READY_CLASSES,
  READY_EXTRAS,
  seasonValue,
  TARIFF_CODE,
  tripError,
  VEHICLE_CLASS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  PriceLine,
  Season,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { EngineError } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { compareTr, foldTurkish } from "@handijitcom/tr";
import { z } from "zod";

import { day, id, nothing } from "../input";
import { quoteRental } from "../quote";
import type { TripWorld } from "../world";
import { TRIP_TABLE } from "../schema";

const PER_CLASS = `(SELECT COUNT(*) FROM trip_vehicle v
  WHERE v.class_id = t.id AND v.deleted_at IS NULL AND v.status <> 'sold')`;

const classRecord = (world: TripWorld): RecordService => {
  const { data } = world;
  return tableRecord(data, {
    table: TRIP_TABLE.vehicle_class,
    select: `t.code AS code, t.name AS name, t.min_driver_age AS min_driver_age,
      t.min_licence_years AS min_licence_years, NULLIF(t.transmission, '') AS transmission,
      NULLIF(t.deposit_amount, 0) AS deposit_amount, t.daily_km_limit AS daily_km_limit,
      t.extra_km_price AS extra_km_price, t.active AS active, ${PER_CLASS} AS vehicle_count`,
    booleans: ["active"],
    search: "t.code || ' ' || t.name",
    name: "t.name",
    sorts: { code: "t.code_key" },
    filters: { active: "t.active" },
    write: ({ value, previous }) => {
      const code = value("code") as string;
      if (
        data.db
          .prepare(
            "SELECT 1 FROM trip_vehicle_class WHERE code_key = ? AND id <> ? AND deleted_at IS NULL"
          )
          .get(uniqueKey(code), previous?.id ?? "") !== undefined
      )
        throw tripError("CONFLICT", "Bu kod kullanılıyor.", "code");
      return {
        code,
        code_key: uniqueKey(code),
        name: value("name"),
        min_driver_age: value("min_driver_age"),
        min_licence_years: value("min_licence_years"),
        transmission: value("transmission") ?? "",
        deposit_amount: value("deposit_amount") ?? 0,
        daily_km_limit: value("daily_km_limit"),
        extra_km_price: value("extra_km_price"),
        active: value("active"),
      };
    },
    canRemove: (row) => {
      const isBooked =
        data.db
          .prepare(
            "SELECT 1 FROM trip_reservation WHERE class_id = ? AND deleted_at IS NULL"
          )
          .get(row.id) !== undefined;
      const isPriced = priceList(world).lines.some(
        ({ classId }) => classId === row.id
      );
      if ((row["vehicle_count"] as number) > 0 || isBooked || isPriced)
        throw tripError(
          "CONFLICT",
          "Aracı, rezervasyonu ya da fiyatı olan sınıf silinmez; “Kullanımda” işaretini kaldırın."
        );
    },
  });
};

const extraRecord = ({
  data,
  services: { products },
}: TripWorld): RecordService =>
  productRecord(data, products, {
    kinds: ["service"],
    codePrefix: "EK-",
    priceIncludesVat: true,
    extra: {
      read: (card) => ({
        per: card.flags.includes(PER_DAY) ? "day" : "rental",
      }),
      input: (draft, { value }) => ({
        ...draft,
        flags: value("per") === "day" ? [PER_DAY] : [],
      }),
    },
  }) as unknown as RecordService;

/** The price list as it is now: the draft being written, else the one in force. */
type PriceList = {
  readonly tariffId: string | null;
  readonly current: Revision | null;
  readonly draft: Revision | null;
  readonly lines: readonly PriceLine[];
};

const priceList = ({ services: { pricing } }: TripWorld): PriceList => {
  const [tariff] = pricing.listTariffs({ code: TARIFF_CODE }).rows;
  if (tariff === undefined)
    return { tariffId: null, current: null, draft: null, lines: [] };
  const read = (one: { readonly id: RevisionId } | null): Revision | null =>
    one === null ? null : pricing.getRevision(one.id);
  const current = read(tariff.current);
  const draft = read(tariff.draft);
  return {
    tariffId: tariff.id,
    current,
    draft,
    lines: priceLines((draft ?? current)?.rows ?? []),
  };
};

/** Writes the whole price list into the draft, opened on the list's first day when there is none. */
const saveDraft = (
  world: TripWorld,
  lines: readonly PriceLine[],
  effectiveFrom?: string
): Revision => {
  const {
    clock,
    services: { pricing },
  } = world;
  const issues = priceIssues(lines);
  if (issues.length > 0)
    throw new EngineError("Fiyat listesini düzeltin.", "INVALID", {
      fields: issues,
    });
  const { tariffId, draft, current } = priceList(world);
  const classes = new Map(
    (
      world.data.db
        .prepare("SELECT id, name FROM trip_vehicle_class")
        .all() as { id: string; name: string }[]
    ).map(({ id: classId, name }) => [classId, name])
  );
  const seasons = new Map(
    world
      .setting<readonly Season[]>("rates.seasons")
      .map(({ code, name }) => [code, name])
  );
  return pricing.saveRevision({
    id: draft?.id ?? null,
    ...(draft === null ? {} : { version: draft.version }),
    tariffId:
      (tariffId as Revision["tariffId"] | null) ??
      pricing.saveTariff({
        id: null,
        code: TARIFF_CODE,
        name: "Kira fiyatları",
        scope: { kind: "general" },
        pricesIncludeVat: true,
      }).id,
    effectiveFrom:
      effectiveFrom ??
      draft?.effectiveFrom ??
      nextStart(clock.today(), current),
    dimensions: [
      { key: "class" },
      { key: "season" },
      { key: "day_type" },
      { key: "days" },
    ],
    rows: priceRows(lines, ({ classId, season }) =>
      [
        classes.get(classId) as string,
        ...(season === null ? [] : [seasons.get(season) ?? season]),
      ].join(", ")
    ),
  });
};

/** The day a new list starts: today, or the day of the one it replaces before that has begun. */
const nextStart = (today: string, current: Revision | null): string =>
  current === null || current.effectiveFrom < today
    ? today
    : current.effectiveFrom;

/** The price list's lines as records, for its Excel file (`PRICE`). */
const priceRecord = (world: TripWorld): RecordService => {
  const seasonsOf = (): readonly Season[] => world.setting("rates.seasons");
  const rowOf = (line: PriceLine): RecordServiceRow => {
    const name = world.record(VEHICLE_CLASS.id).get(line.classId)?.["name"];
    const season =
      seasonsOf().find(({ code }) => code === line.season)?.name ?? line.season;
    return {
      id: `${line.classId}~${seasonValue(line.season)}`,
      version: 1,
      created_at: "",
      updated_at: "",
      deleted_at: null,
      label: [name, ...(season === null ? [] : [season])].join(" · "),
      vehicle_class: line.classId,
      season,
      weekend: line.weekend,
      ...Object.fromEntries(
        DAY_TIERS.map(({ field }, index) => [field, line.prices[index] ?? null])
      ),
    };
  };
  const rows = (): RecordServiceRow[] => priceList(world).lines.map(rowOf);
  const seasonCode = (name: string | null): string | null => {
    if (name === null || name === "") return null;
    const season = seasonsOf().find(
      (one) => foldTurkish(one.name) === foldTurkish(name)
    );
    if (season === undefined)
      throw tripError(
        "INVALID",
        `“${name}” adında bir sezon yok; önce Fiyatlar › Kurallar'da sezonu yazın.`,
        "season"
      );
    return season.code;
  };
  const without = (rowId: string): PriceLine[] =>
    priceList(world).lines.filter((line) => rowOf(line).id !== rowId);
  return {
    list: ({ search, offset, limit }) => {
      const words = foldTurkish(search).split(" ");
      const found = rows()
        .filter((row) =>
          words.every((word) =>
            foldTurkish(row["label"] as string).includes(word)
          )
        )
        .sort((one, other) =>
          compareTr(one["label"] as string, other["label"] as string)
        );
      return { rows: found.slice(offset, offset + limit), total: found.length };
    },
    get: (rowId) => rows().find((row) => row.id === rowId) ?? null,
    save: ({ id: rowId, values }, previous) => {
      const value = (field: string): unknown =>
        (Object.hasOwn(values, field) ? values[field] : previous?.[field]) ??
        null;
      const line: PriceLine = {
        classId: value("vehicle_class") as string,
        season: seasonCode(value("season") as string | null),
        prices: DAY_TIERS.map(({ field }) => value(field) as number | null),
        weekend: value("weekend") as number | null,
      };
      const saved = rowOf(line).id;
      // A line of the same class and season is the one a price file brings again.
      const others = without(rowId ?? saved);
      saveDraft(world, [...others, line]);
      return saved;
    },
    // Taken back, a line is what the list in force says again, or gone; a draft that says
    // nothing else than the list in force is no draft.
    remove: ({ id: rowId }) => {
      const { current, draft } = priceList(world);
      const inForce = priceLines(current?.rows ?? []);
      const kept = inForce.filter((line) => rowOf(line).id === rowId);
      const left = [...without(rowId), ...(draft === null ? [] : kept)];
      const isSame =
        left.length === inForce.length &&
        left.every((line) =>
          inForce.some((one) => JSON.stringify(one) === JSON.stringify(line))
        );
      if (draft !== null && (left.length === 0 || isSame))
        world.services.pricing.removeRevision(draft.id, draft.version);
      else saveDraft(world, left);
    },
  };
};

const kurus = z.number().int().min(0).max(100_000_000_000);
const line = z.object({
  classId: id,
  season: z.string().nullable(),
  prices: z.array(kurus.nullable()).length(DAY_TIERS.length),
  weekend: kurus.nullable(),
});
const revision = z.object({ revision: id, version: z.number().int() });
const raise = z.object({
  change: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("percent"),
      percent: z
        .number()
        .int()
        .refine((value) => value !== 0, "Oranı yazın."),
    }),
    z.object({
      kind: z.literal("amount"),
      amount: z
        .number()
        .int()
        .refine((value) => value !== 0, "Tutarı yazın."),
    }),
  ]),
  /** The new prices are a multiple of this, in kuruş. */
  step: z.number().int().min(1).max(100_000).default(100),
  classes: z.array(id).default([]),
  seasons: z.array(z.string()).default([]),
  effectiveFrom: day,
});

/** `rates`: the vehicle classes, the extras, the price list and what a rental costs. */
const ratesModule = (world: TripWorld): OperationTable => {
  const { bridge, operations, services, setting } = world;
  const { pricing } = services;

  /** A raise as the package takes it: over the draft being written, else over the list in force. */
  const raiseOf = ({
    change,
    step,
    classes,
    seasons,
    effectiveFrom,
  }: z.infer<typeof raise>): Parameters<typeof pricing.raise>[0] => {
    const { tariffId, draft } = priceList(world);
    if (tariffId === null)
      throw tripError("NOT_FOUND", "Önce fiyatları yazın.");
    const when = {
      ...(classes.length === 0 ? {} : { class: classes }),
      ...(seasons.length === 0 ? {} : { season: seasons }),
    };
    return {
      tariffId: tariffId as Revision["tariffId"],
      ...(draft === null
        ? {}
        : { revisionId: draft.id, version: draft.version }),
      effectiveFrom,
      change,
      rounding: { step },
      ...(Object.keys(when).length === 0 ? {} : { select: { when } }),
    };
  };
  const shown = (one: Revision | null) =>
    one === null
      ? null
      : {
          id: one.id,
          version: one.version,
          no: one.revisionNo,
          effectiveFrom: one.effectiveFrom,
          lines: priceLines(one.rows),
        };

  return {
    ...bridge(VEHICLE_CLASS, classRecord(world)),
    ...bridge(EXTRA, extraRecord(world)),
    ...bridge(PRICE, priceRecord(world)),
    ...operationTable(operations, "rates", {
      "rates.tariff.read": operation({
        input: nothing,
        run: () => {
          const { tariffId, current, draft } = priceList(world);
          return {
            current: shown(current),
            draft: shown(draft),
            seasons: setting<readonly Season[]>("rates.seasons"),
            history:
              tariffId === null
                ? []
                : pricing
                    .revisions(tariffId as Revision["tariffId"])
                    .filter((one) => one.status === "published")
                    .map((one) => ({
                      ...(shown(pricing.getRevision(one.id)) as object),
                      publishedAt: one.publishedAt,
                    })),
          };
        },
      }),
      "rates.tariff.save": operation({
        input: z.object({
          effectiveFrom: day,
          version: z.number().int().nullable().default(null),
          lines: z.array(line).min(1, "En az bir fiyat satırı yazın.").max(500),
        }),
        undo: "Fiyat taslağı kaydedildi",
        run: ({ effectiveFrom, version, lines }) => {
          const { draft } = priceList(world);
          if ((draft?.version ?? null) !== version)
            throw tripError(
              "CONFLICT",
              "Fiyat taslağı bu arada değişti; sayfayı yenileyip yeniden deneyin."
            );
          return shown(saveDraft(world, lines, effectiveFrom));
        },
      }),
      "rates.tariff.publish": operation({
        input: revision,
        write: true,
        run: (input) =>
          shown(
            // A price put right the same day replaces the one published before it; what was priced
            // with that one keeps it.
            pricing.publishRevision(
              input.revision as RevisionId,
              input.version,
              { replaceSameDay: true }
            )
          ),
      }),
      "rates.tariff.discard": operation({
        input: revision,
        undo: "Fiyat taslağı silindi",
        run: (input) => {
          pricing.removeRevision(input.revision as RevisionId, input.version);
        },
      }),
      "rates.tariff.raisePreview": operation({
        input: raise,
        run: (input) => {
          const { raised, skipped } = pricing.previewRaise(raiseOf(input));
          return { raised, skipped };
        },
      }),
      "rates.tariff.bulkRaise": operation({
        input: raise,
        undo: "Fiyatlar toplu değişti",
        run: (input) => shown(pricing.raise(raiseOf(input)).revision),
      }),
      "rates.quote": operation({
        input: z.object({
          vehicleClass: id,
          startsAt: z.string().length(16),
          endsAt: z.string().length(16),
          extras: z
            .array(
              z.object({ extra: id, qty: z.number().int().min(1).max(99) })
            )
            .default([]),
        }),
        run: (input) => quoteRental(world, input),
      }),
      "rates.setup": operation({
        input: nothing,
        undo: "Hazır listeler eklendi",
        run: () => {
          const add = (
            record: string,
            ready: readonly Readonly<Record<string, StoredValue>>[],
            defaults: Readonly<Record<string, StoredValue>>
          ): number => {
            const service = world.record(record);
            const isEmpty =
              service.list({
                search: "",
                filters: {},
                sort: { field: "name", direction: "asc" },
                offset: 0,
                limit: 1,
              }).total === 0;
            if (!isEmpty) return 0;
            for (const values of ready)
              service.save(
                { id: null, version: null, values: { ...defaults, ...values } },
                null
              );
            return ready.length;
          };
          return {
            classes: add(VEHICLE_CLASS.id, READY_CLASSES, { active: true }),
            extras: add(EXTRA.id, READY_EXTRAS, {
              sale_price: 0,
              // Out of use until the user writes its price.
              active: false,
            }),
          };
        },
      }),
    }),
  };
};

export { priceList, ratesModule };
