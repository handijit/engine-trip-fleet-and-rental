import type { ObjectId, PlanRuleId, PlanView } from "@handijitcom/domain-asset";
import { createStore } from "@handijitcom/data/sqlite";
import {
  EXPENSE,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { day, id } from "../input";
import { TRIP_TABLE } from "../schema";
import type { TripWorld } from "../world";

/** How far ahead a maintenance is shown, in days. */
const DUE_DAYS = 30;

const wallTime = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/, "Gün ve saati yazın.");
const km = z.number().int().min(0).max(5_000_000);
const kurus = z.number().int().min(0).max(100_000_000_000);

const planOf = (view: PlanView) => ({
  id: view.id,
  version: view.version,
  name: view.name,
  everyMonths: view.interval?.every ?? null,
  everyKm: view.meterEvery,
  startOn: view.startOn,
  startKm: view.startMeter,
  lastOn: view.state.lastDoneOn,
  lastKm: view.state.lastDoneMeter,
  nextOn: view.state.nextOn,
  nextKm: view.state.nextMeter,
  /** The day the km is expected to be reached, from the last readings. */
  forecastOn: view.state.forecastOn,
  dueOn: view.state.dueOn,
  isKmDue: view.state.meterDue,
  status: view.status,
});

/** `upkeep`: the maintenance plans, what is due, and a vehicle's way to the workshop and back. */
const upkeepModule = (world: TripWorld): OperationTable => {
  const { cards, clock, data, fleet, hooks, operations, services, wallNow } =
    world;
  const { plans, meters } = services.assets;
  const store = createStore(data, TRIP_TABLE.vehicle);

  const setStatus = (
    vehicle: string,
    status: string,
    note = "",
    until: string | null = null
  ): void => {
    store.update(vehicle, store.require(vehicle)["version"] as number, {
      status,
      status_note: note,
      status_until: until,
    });
  };
  const isRented = (vehicle: string): boolean =>
    data.db
      .prepare(
        "SELECT 1 FROM trip_rental_line WHERE vehicle_id = ? AND status = 'out' AND deleted_at IS NULL"
      )
      .get(vehicle) !== undefined;

  /** The plans due within some days, the most pressing first, of the vehicles in the fleet. */
  const due = (withinDays: number) => {
    const fleetOf = new Map(
      (
        data.db
          .prepare(
            `SELECT object_id AS objectId, id FROM trip_vehicle
             WHERE deleted_at IS NULL AND status NOT IN ('sold', 'out_of_service')`
          )
          .all() as { objectId: string; id: string }[]
      ).map((row) => [row.objectId, row.id])
    );
    return plans.due({ on: clock.today(), withinDays }).flatMap((view) => {
      const vehicle = fleetOf.get(view.objectId);
      if (vehicle === undefined) return [];
      const card = cards.profile(view.objectId);
      return [
        {
          ...planOf(view),
          vehicle,
          plate: card.plate,
          title: `${card.make} ${card.model}`.trim(),
          currentKm: view.state.currentMeter,
        },
      ];
    });
  };

  hooks.todayItems.push((today) =>
    due(DUE_DAYS).map((plan) => {
      const isLate = plan.isKmDue || (plan.dueOn as string) < today;
      return {
        group: "upkeep",
        id: plan.id,
        record: plan.vehicle,
        title: `${plan.plate} · ${plan.name}`,
        text: plan.isKmDue
          ? `${(plan.nextKm as number).toLocaleString("tr")} km doldu`
          : isLate
            ? "Günü geçti"
            : "Günü yaklaşıyor",
        tone: isLate ? "danger" : "warning",
      };
    })
  );

  return operationTable(operations, "upkeep", {
    "upkeep.plan.list": operation({
      input: z.object({ vehicle: id }),
      run: ({ vehicle }) =>
        plans
          .list(cards.keysOf(vehicle).objectId as ObjectId, {
            today: clock.today(),
          })
          .map(planOf),
    }),
    "upkeep.plan.set": operation({
      input: z
        .object({
          /** One vehicle, or every vehicle of a class. */
          vehicle: id.optional(),
          vehicleClass: id.optional(),
          plan: z
            .object({ id, version: z.number().int() })
            .nullable()
            .default(null),
          name: z.string().trim().min(1, "Bakımın adını yazın.").max(80),
          everyMonths: z.number().int().min(1).max(120).nullable(),
          everyKm: z.number().int().min(100).max(1_000_000).nullable(),
          startOn: day.optional(),
          startKm: km.nullable().optional(),
        })
        .refine(
          (input) => input.everyMonths !== null || input.everyKm !== null,
          {
            path: ["everyMonths"],
            message: "Ay ya da km aralığından en az birini yazın.",
          }
        )
        .refine(
          (input) =>
            (input.vehicle === undefined) !==
            (input.vehicleClass === undefined),
          { path: ["vehicle"], message: "Aracı ya da sınıfı seçin." }
        ),
      undo: "Bakım planı kaydedildi",
      run: ({
        vehicle,
        vehicleClass,
        plan,
        name,
        everyMonths,
        everyKm,
        ...start
      }) => {
        const targets =
          vehicle === undefined
            ? store
                .list({
                  where: "class_id = ? AND status <> 'sold'",
                  params: [vehicleClass as string],
                })
                .map((row) => row["object_id"] as string)
            : [cards.keysOf(vehicle).objectId];
        for (const target of targets) {
          const objectId = target as ObjectId;
          // The same plan over a class is one plan on a vehicle, not two.
          const known =
            plan ??
            plans.list(objectId).find((view) => view.name === name) ??
            null;
          plans.save({
            id: known === null ? null : (known.id as PlanRuleId),
            ...(known === null ? {} : { version: known.version }),
            objectId,
            name,
            kind: "maintenance",
            interval:
              everyMonths === null
                ? null
                : { unit: "month", every: everyMonths },
            meterEvery: everyKm,
            ...(known !== null && start.startOn === undefined
              ? {}
              : {
                  startOn: start.startOn ?? clock.today(),
                  startMeter:
                    start.startKm ?? meters.last(objectId)?.value ?? null,
                }),
          });
        }
        return { vehicles: targets.length };
      },
    }),
    "upkeep.plan.remove": operation({
      input: z.object({ plan: id, version: z.number().int() }),
      undo: "Bakım planı silindi",
      run: ({ plan, version }) => {
        plans.remove(plan as PlanRuleId, version);
      },
    }),
    "upkeep.due": operation({
      input: z.object({ days: z.number().int().min(0).max(365) }).optional(),
      run: (input) => due(input?.days ?? DUE_DAYS),
    }),
    "upkeep.record": operation({
      input: z.object({
        vehicle: id,
        plan: id.nullable().default(null),
        doneOn: day,
        km: km.nullable().default(null),
        amount: kurus.default(0),
        vat: kurus.default(0),
        supplier: id.nullable().default(null),
        note: z.string().max(500).default(""),
      }),
      undo: "Bakım kaydedildi",
      run: ({
        vehicle,
        plan,
        doneOn,
        km: value,
        amount,
        vat,
        supplier,
        note,
      }) => {
        if (doneOn > clock.today())
          throw tripError(
            "INVALID",
            "Bakımın günü bugünden sonra olamaz.",
            "doneOn"
          );
        const objectId = cards.keysOf(vehicle).objectId as ObjectId;
        if (value !== null && meters.last(objectId)?.value !== value) {
          const { flag } = meters.post({
            objectId,
            // A past day's reading is the end of that day; today's is of now.
            ...(doneOn === clock.today()
              ? {}
              : { at: `${doneOn}T20:59:00.000Z` }),
            value,
          });
          if (flag !== null)
            throw tripError(
              "INVALID",
              "Bu km aracın öteki okumalarıyla uyuşmuyor; kontrol edin.",
              "km"
            );
        }
        const expense =
          amount === 0
            ? null
            : world.record(EXPENSE.id).save(
                {
                  id: null,
                  version: null,
                  values: {
                    vehicle,
                    expense_kind: "maintenance",
                    spent_on: doneOn,
                    amount,
                    vat_amount: vat,
                    supplier,
                    km: value,
                    note,
                  },
                },
                null
              );
        if (plan !== null)
          plans.complete({
            ruleId: plan as PlanRuleId,
            doneOn,
            meter: value,
            source:
              expense === null
                ? null
                : { type: TRIP_RECORD_TYPES.vehicleExpense, id: expense },
            note,
          });
        if (store.require(vehicle)["status"] === "maintenance")
          setStatus(vehicle, "available");
        return { expense };
      },
    }),
    "upkeep.send": operation({
      input: z.object({
        vehicle: id,
        until: wallTime.nullable().default(null),
        note: z.string().trim().min(1, "Nedenini yazın.").max(200),
      }),
      undo: "Araç bakıma alındı",
      run: ({ vehicle, until, note }) => {
        const now = wallNow();
        if (until !== null && until <= now)
          throw tripError("INVALID", "Dönüş zamanı ileride olmalı.", "until");
        if (store.require(vehicle)["status"] === "sold")
          throw tripError("WRONG_STATUS", "Satılmış araç bakıma alınmaz.");
        const [line] = fleet.linesOf(vehicle, {
          startsAt: now,
          endsAt: until ?? "9999-12-31T23:59",
        });
        if (line !== undefined)
          throw tripError(
            "CONFLICT",
            line.isOut
              ? "Araç kirada; döndükten sonra bakıma alın."
              : "Araç bu tarihlerde kiralanmış; önce kiralamaya başka araç verin."
          );
        setStatus(vehicle, "maintenance", note, until);
      },
    }),
    "upkeep.back": operation({
      input: z.object({ vehicle: id }),
      undo: "Araç müsait",
      run: ({ vehicle }) => {
        if (
          isRented(vehicle) ||
          !["maintenance", "damaged", "out_of_service"].includes(
            store.require(vehicle)["status"] as string
          )
        )
          throw tripError("WRONG_STATUS", "Araç zaten kullanımda.");
        setStatus(vehicle, "available");
      },
    }),
  });
};

export { upkeepModule };
