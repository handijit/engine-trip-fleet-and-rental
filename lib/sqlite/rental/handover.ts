import { createStore } from "@handijitcom/data/sqlite";
import type { ObjectId, ReadingId } from "@handijitcom/domain-asset";
import type { AccountId } from "@handijitcom/domain-party";
import type { Kurus } from "@handijitcom/decimal";
import type {
  DamageMarkId,
  DamageMarkInput,
} from "@handijitcom/domain-vehicle";
import {
  checkAvailability,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { rentalCompany } from "../company";
import { extrasOf, isUnderRegulation } from "../contracts";
import type {
  ContractRow,
  Contracts,
  HandoverRow,
  LineRow,
} from "../contracts";
import { damageMark, id, instantOf, km, reason, wallTime } from "../input";
import { draftInvoice } from "../invoicing";
import { TRIP_TABLE } from "../schema";
import type { TripWorld } from "../world";
import type { Closing } from "./closing";
import { depositAskedOf } from "./deposit";
import { refuseBusy } from "./plan";
import { shareRent } from "./share";

const MONTHLY = { schema: 1, frequency: "monthly" } as const;
/** A signature's picture, as the signature field gives it. */
const SIGNATURE = z
  .string()
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/u, "İmza okunamadı.")
  .max(700_000);

const look = z.object({
  km,
  /** The km rose faster than a car drives in a day, and the user says it is right. */
  isKmSure: z.boolean().default(false),
  fuel: z.number().int().min(0).max(8),
  marks: z.array(damageMark).max(100).default([]),
  removed: z
    .array(z.object({ id, version: z.number().int() }))
    .max(100)
    .default([]),
});
const handover = look.extend({
  contract: id,
  at: wallTime.optional(),
  checklist: z
    .array(
      z.object({ name: z.string().trim().min(1).max(80), isThere: z.boolean() })
    )
    .max(30)
    .default([]),
  note: z.string().trim().max(1_000).default(""),
});
type Look = z.infer<typeof look>;
type LookRow = Look & {
  readonly at: string;
  readonly checklist?: z.infer<typeof handover>["checklist"];
  readonly isClean?: boolean;
  readonly leftAt?: string | null;
  readonly note?: string;
};

/** The vehicle's way to the renter, to another vehicle's place and back. */
const handoverOperations = (
  world: TripWorld,
  contracts: Contracts,
  closing: Closing
): OperationTable => {
  const { cards, clock, deposits, fleet, operations, outputs, services } =
    world;
  const { assets, billingSchedule, cars } = services;
  const vehicles = createStore(world.data, TRIP_TABLE.vehicle);

  /** The moment of a handover: now, or one the user writes, never one to come. */
  const momentOf = (at: string | undefined): string => {
    const now = world.wallNow();
    if (at !== undefined && at > now)
      throw tripError("INVALID", "Teslim anı ileride olamaz.", "at");
    return at ?? now;
  };

  /** Writes a look at a vehicle: its slip's row, its km and its damage. */
  const writeLook = (
    line: LineRow,
    kind: "in" | "out",
    {
      at,
      km: value,
      isKmSure,
      fuel,
      marks,
      removed,
      checklist = [],
      isClean = true,
      leftAt = null,
      note = "",
    }: LookRow,
    // A change of vehicles has two looks in one form.
    kmField = "km"
  ): string => {
    const objectId = cards.keysOf(line.vehicle_id).objectId as ObjectId;
    // A handover of this minute is later than what was written in the same minute.
    const moment =
      at === world.wallNow()
        ? new Date(world.clock.now()).toISOString()
        : instantOf(at);
    const slip = contracts.handovers.insert({
      line_id: line.id,
      kind,
      at,
      km: value,
      fuel_eighths: fuel,
      checklist_json: JSON.stringify(checklist),
      clean: isClean,
      contactless: leftAt !== null,
      left_at: leftAt,
      note,
    })["id"] as string;
    const source = { type: TRIP_RECORD_TYPES.handover, id: slip };
    const reading = assets.meters.post({
      objectId,
      at: moment,
      value,
      source,
    });
    if (reading.flag === "fast" && isKmSure)
      assets.meters.confirm(reading.id as ReadingId);
    else if (reading.flag !== null)
      throw tripError(
        "INVALID",
        reading.flag === "fast"
          ? "Km son okumaya göre çok hızlı artmış; doğruysa “Km doğru” işaretini koyun."
          : "Km, aracın öteki okumalarına uymuyor; geriye gidemez.",
        kmField,
        { reason: reading.flag }
      );
    if (marks.length > 0 || removed.length > 0)
      cars.damage.record({
        objectId,
        source,
        foundAt: moment,
        marks: marks as unknown as DamageMarkInput[],
        removed: removed as { id: DamageMarkId; version: number }[],
      });
    return slip;
  };

  const isOut = (vehicle: string): boolean =>
    contracts.lines.list({
      where: "vehicle_id = ? AND status = 'out'",
      params: [vehicle],
    }).length > 0;
  /** What keeps a vehicle from leaving the yard. */
  const checkVehicle = (contract: ContractRow, vehicle: string): void => {
    const row = vehicles.require(vehicle);
    if (row["status"] !== "available" || isOut(vehicle))
      throw tripError(
        "CONFLICT",
        "Araç şu anda müsait değil; başka araç seçin.",
        "vehicle"
      );
    if (!isUnderRegulation(contract)) return;
    const isLate = assets.plans
      .list(row["object_id"] as ObjectId, { today: clock.today() })
      .some(
        ({ state }) =>
          state.meterDue ||
          (state.dueOn !== null && state.dueOn < clock.today())
      );
    if (isLate)
      throw tripError(
        "BLOCKED",
        "Aracın bakımı geçmiş; bakım yapılıp yazılmadan teslim edilmez (Kiralama Yön. md. 15/3).",
        "vehicle",
        { reason: "maintenanceLate" }
      );
  };

  /** A long rental's months from the day it starts; the first is charged at once. */
  const openSchedule = (contract: ContractRow, startsOn: string): string => {
    const { id: schedule } = billingSchedule.saveSchedule({
      accountId: contract.account_id as AccountId,
      sourceType: TRIP_RECORD_TYPES.contract,
      sourceId: contract.id,
      amount: contract.total as Kurus,
      rule: { ...MONTHLY, start: startsOn },
      startsOn,
      endsOn: contracts.lastDay(contract.starts_at, contract.ends_at),
      proration: "daily",
      description: contract.code,
    });
    return schedule;
  };

  const giveOut = (input: z.infer<typeof handover>): { handover: string } => {
    const contract = contracts.need(input.contract);
    const line = contracts.lastLine(contract.id);
    if (contract.status !== "draft")
      throw tripError(
        "WRONG_STATUS",
        "Bu kiralamanın aracı zaten teslim edildi."
      );
    const at = momentOf(input.at);
    const on = at.slice(0, 10);
    checkVehicle(contract, line.vehicle_id);
    if (
      contracts
        .driversOf(contract.id)
        .some(({ licence_valid_until: until }) => until !== null && until < on)
    )
      throw tripError(
        "BLOCKED",
        "Ehliyetinin süresi geçmiş sürücü var; araç teslim edilmez (Kiralama Yön. md. 17/1).",
        undefined,
        { reason: "licence" }
      );
    const vehicleClass = world.record(VEHICLE.id).get(line.vehicle_id)?.[
      "vehicle_class"
    ] as string;
    if (
      depositAskedOf(world, contracts, contract) > 0 &&
      deposits.heldOf({ type: TRIP_RECORD_TYPES.contract, id: contract.id }) ===
        0
    )
      throw tripError(
        "BLOCKED",
        "Bu sınıfta teminat alınır; önce teminatı yazın.",
        undefined,
        { reason: "depositMissing" }
      );
    const { missing } = rentalCompany(world);
    if (
      world.hooks.papers.isAsked &&
      isUnderRegulation(contract) &&
      missing.length > 0
    )
      throw tripError(
        "BLOCKED",
        `Sözleşme basılamaz; Ayarlar › Firma'da eksik: ${missing.join(", ")} (Kiralama Yön. md. 10/3-a).`,
        undefined,
        { reason: "companyMissing", missing: [...missing] }
      );

    // Given before its time, it is away from now on: another's place in between is kept.
    const startsAt = at < line.starts_at ? at : line.starts_at;
    if (startsAt < line.starts_at)
      refuseBusy(
        checkAvailability(
          {
            vehicleId: line.vehicle_id,
            startsAt,
            endsAt: line.ends_at,
            except: line.id,
          },
          fleet.planOf(vehicleClass, { startsAt, endsAt: line.ends_at })
        ),
        true
      );
    const slip = writeLook(line, "out", { ...input, at });
    contracts.lines.update(line.id, line.version, {
      status: "out",
      starts_at: startsAt,
    });
    const schedule =
      contract.kind === "long_term"
        ? openSchedule(contract, contract.starts_at.slice(0, 10))
        : null;
    contracts.update(contract.id, {
      status: "open",
      billing_schedule_id: schedule,
    });
    if (schedule === null)
      contracts.setDebt(contract, {
        amount: contract.total,
        on,
        extras: extrasOf(contract),
        reason: contract.price_manual === 1 ? contract.manual_reason : "",
      });
    else accrueRent(world, schedule);
    contracts.payAhead(contracts.need(contract.id));
    contracts.notice(contract.id, line.id, "start");
    return { handover: slip };
  };

  /**
   * Ends the months on the day the vehicle came back. A last month nothing was paid for is counted
   * by its days; one that is paid or invoiced stays as it is, corrected by hand if the two agree.
   */
  const endSchedule = (contract: ContractRow, returnedAt: string): void => {
    const schedule = billingSchedule.getSchedule(
      contract.billing_schedule_id as never
    );
    const last = contracts.lastDay(contract.starts_at, returnedAt);
    billingSchedule.saveSchedule({
      id: schedule.id,
      version: schedule.version,
      accountId: schedule.accountId,
      sourceType: schedule.sourceType,
      sourceId: schedule.sourceId,
      amount: schedule.amount,
      rule: schedule.rule,
      startsOn: schedule.startsOn,
      endsOn: last,
      proration: schedule.proration,
      description: schedule.description,
    });
    for (const accrual of billingSchedule.listAccruals({
      scheduleId: schedule.id,
      limit: 1000,
    }).rows) {
      const drafts = services.invoices.liveInvoices({
        origin: { type: "billingschedule.accrual", id: accrual.id },
      });
      if (
        (accrual.periodEnd as string) <= last ||
        accrual.openAmount !== accrual.amount ||
        drafts.some(({ finalizedAt }) => finalizedAt !== null)
      )
        continue;
      for (const draft of drafts)
        services.documents.removeDraft(draft.id, draft.version);
      // The days before keep the whole month; what is left of it is charged today.
      billingSchedule.reverseAccrual(
        accrual.id,
        "Araç erken döndü",
        clock.today()
      );
    }
    accrueRent(world, schedule.id);
  };

  const takeBack = (
    input: z.infer<typeof back>
  ): { handover: string; isClosed: boolean } => {
    const contract = contracts.need(input.contract);
    const line = contracts.lastLine(contract.id);
    if (contract.status !== "open")
      throw tripError("WRONG_STATUS", "Bu kiralamanın aracı kirada değil.");
    const at = momentOf(input.at);
    const { at: outAt, km: outKm } = contracts.handoverOf(line.id, "out") as {
      at: string;
      km: number;
    };
    if (at < outAt)
      throw tripError("INVALID", "İade teslimden önce olamaz.", "at");
    if (input.km < outKm)
      throw tripError(
        "INVALID",
        `Teslimde km ${outKm.toLocaleString("tr")} idi; iade km'si bundan küçük olamaz.`,
        "km"
      );
    if (input.leftAt !== null && (input.leftAt > at || input.leftAt < outAt))
      throw tripError(
        "INVALID",
        "Bırakma anı teslim ile iade arasında olmalı.",
        "leftAt"
      );
    // Left without meeting anyone, it is back from the moment it was left (md. 12).
    const returnedAt = input.leftAt ?? at;
    const slip = writeLook(line, "in", { ...input, at });
    contracts.lines.update(line.id, line.version, {
      status: "returned",
      returned_at: returnedAt,
    });
    contracts.update(contract.id, { status: "returned" });
    if (contract.billing_schedule_id !== null)
      endSchedule(contract, returnedAt);
    shareRent(world, contract.id);
    contracts.notice(contract.id, line.id, "end");
    setVehicle(line.vehicle_id, input.vehicleStatus, input.note);
    closing.settleClean(contract.id);
    return {
      handover: slip,
      isClosed: contracts.need(contract.id).status === "closed",
    };
  };
  const setVehicle = (vehicle: string, status: string, note: string): void => {
    if (status !== "available")
      vehicles.update(vehicle, vehicles.require(vehicle)["version"] as number, {
        status,
        status_note: note,
        status_until: null,
      });
  };

  const state = z.enum(["available", "damaged", "maintenance"]);
  const back = handover.extend({
    isClean: z.boolean().default(true),
    leftAt: wallTime.nullable().default(null),
    vehicleStatus: state.default("available"),
  });
  const swap = z.object({
    contract: id,
    vehicle: id,
    reason,
    at: wallTime.optional(),
    from: look.extend({ vehicleStatus: state.default("available") }),
    to: look,
  });

  const slipOf = (slip: string): HandoverRow => {
    const row = contracts.handovers.get(slip);
    if (row === undefined) throw tripError("NOT_FOUND", "Tutanak bulunamadı.");
    return row as unknown as HandoverRow;
  };
  const contractOf = ({ line_id: line }: HandoverRow): ContractRow =>
    contracts.need(contracts.lines.require(line)["contract_id"] as string);
  /** Whether the renter was charged for a damage of this vehicle's rental. */
  const isDamageAsked = (line: string): boolean =>
    world.data.db
      .prepare(
        `SELECT 1 FROM trip_chargeback WHERE line_id = ? AND kind IN ('damage','value_loss')
           AND status IN ('charged','disputed') AND deleted_at IS NULL`
      )
      .get(line) !== undefined;

  // A slip that is printed or saved as a PDF is the renter's copy: nothing more is asked.
  world.hooks.handedOut.push(({ output, record, by }) => {
    if (output !== "handover-slip") return;
    const row = slipOf(record);
    if (row.given_as !== "") return;
    contracts.handovers.update(record, row.version, {
      given_as: by === "pdf" ? "electronic" : "paper",
    });
    const contract = contractOf(row);
    // The contract is final with it. A sample's may still lack the company's facts: it is kept
    // when first printed.
    if (isUnderRegulation(contract) && rentalCompany(world).missing.length > 0)
      return;
    outputs.render({ output: "rental-contract", record: contract.id });
  });

  return operationTable(operations, "rental", {
    "rental.handover.out": operation({
      input: handover,
      undo: "Araç teslim edildi",
      run: giveOut,
    }),
    "rental.handover.in": operation({
      input: back,
      undo: "Araç iade alındı",
      run: takeBack,
    }),
    // The papers of a handover: signed or given to the renter, they no longer change.
    "rental.handover.sign": operation({
      input: z.object({
        handover: id,
        signature: SIGNATURE.nullable().default(null),
        givenAs: z.enum(["paper", "electronic"]).nullable().default(null),
      }),
      write: true,
      run: ({ handover: slip, signature, givenAs }) => {
        const row = slipOf(slip);
        if (row.given_as !== "" || (row.signature !== "" && signature !== null))
          throw tripError(
            "WRONG_STATUS",
            "Bu tutanak imzalandı ya da verildi; değişmez."
          );
        if (signature === null && givenAs === null)
          throw tripError(
            "INVALID",
            "İmzayı alın ya da nüshanın nasıl verildiğini seçin.",
            "givenAs"
          );
        contracts.handovers.update(slip, row.version, {
          ...(signature === null ? {} : { signature }),
          given_as: givenAs ?? "",
        });
        // The sample has no company's facts to print yet; its papers are kept when first printed.
        if (!world.hooks.papers.isAsked) return;
        outputs.render({
          output: "rental-contract",
          record: contractOf(row).id,
        });
        outputs.render({ output: "handover-slip", record: slip });
      },
    }),
    // Marked by mistake: the renter has no copy yet, and the papers follow the record again.
    "rental.handover.ungive": operation({
      input: z.object({ handover: id }),
      write: true,
      run: ({ handover: slip }) => {
        const row = slipOf(slip);
        if (row.given_as === "")
          throw tripError("WRONG_STATUS", "Bu belge zaten verilmemiş.");
        if (row.signature !== "")
          throw tripError(
            "BLOCKED",
            "Ekranda imzalanan belge verilmiş kalır.",
            undefined,
            { reason: "signed" }
          );
        if (row.kind === "out" && isDamageAsked(row.line_id))
          throw tripError(
            "BLOCKED",
            "Hasar bedeli bu belgeye dayanarak yansıtıldı; önce yansıtmadan vazgeçin (Kiralama Yön. md. 16/5, 16/6).",
            undefined,
            { reason: "damageCharged" }
          );
        contracts.handovers.update(slip, row.version, { given_as: "" });
      },
    }),
    "rental.swap": operation({
      input: swap,
      write: true,
      run: (input) => {
        const contract = contracts.need(input.contract);
        const line = contracts.lastLine(contract.id);
        if (contract.status !== "open")
          throw tripError("WRONG_STATUS", "Yalnız kiradaki araç değiştirilir.");
        if (input.vehicle === line.vehicle_id)
          throw tripError("INVALID", "Başka bir araç seçin.", "vehicle");
        const at = momentOf(input.at);
        const { km: outKm } = contracts.handoverOf(line.id, "out") as {
          km: number;
        };
        if (input.from.km < outKm)
          throw tripError(
            "INVALID",
            `Teslimde km ${outKm.toLocaleString("tr")} idi; km bundan küçük olamaz.`,
            "from.km"
          );
        checkVehicle(contract, input.vehicle);
        const given = world.record(VEHICLE.id).get(input.vehicle);
        // A late rental's place ends where the new one's starts.
        const endsAt =
          contract.ends_at > at ? contract.ends_at : `${at.slice(0, 10)}T23:59`;
        refuseBusy(
          checkAvailability(
            { vehicleId: input.vehicle, startsAt: at, endsAt },
            fleet.planOf(given?.["vehicle_class"] as string, {
              startsAt: at,
              endsAt,
            })
          ),
          true
        );
        const from = writeLook(line, "in", { ...input.from, at }, "from.km");
        contracts.lines.update(line.id, line.version, {
          status: "swapped",
          returned_at: at,
        });
        const next = contracts.lines.insert({
          contract_id: contract.id,
          vehicle_id: input.vehicle,
          starts_at: at,
          ends_at: endsAt,
          status: "out",
          swapped_from_id: line.id,
          swap_reason: input.reason,
        }) as unknown as LineRow;
        contracts.update(contract.id, { vehicle_id: input.vehicle });
        shareRent(world, contract.id);
        const to = writeLook(next, "out", { ...input.to, at }, "to.km");
        contracts.notice(contract.id, next.id, "change");
        setVehicle(line.vehicle_id, input.from.vehicleStatus, input.reason);
        return { from, to };
      },
    }),
    // Every month that has come: its rent on the account and its invoice's draft, once.
    "rental.longTerm.accrue": operation({
      input: z.object({}).optional(),
      write: true,
      run: () => ({ created: accrueRent(world) }),
    }),
  });
};

/** Charges the months that have started, of one schedule or of all; answers how many were new. */
const accrueRent = (world: TripWorld, schedule?: string): number => {
  const { clock, services } = world;
  const { created } = services.billingSchedule.runSchedules({
    upTo: clock.today(),
    postedOn: clock.today(),
    ...(schedule === undefined ? {} : { scheduleIds: [schedule as never] }),
  });
  for (const {
    id: accrual,
    accountId,
    dueDate,
    partyMovementId: movementId,
  } of created) {
    // A month is due the day it starts; a debt without a day of its own is never late.
    services.party.ledger.setDue({ movementId, dueOn: dueDate });
    services.party.ledger.settle(accountId);
    draftInvoice(world, { type: "billingschedule.accrual", id: accrual });
  }
  // A month of a swapped contract is of the vehicles that were out in it.
  for (const billed of new Set(created.map(({ scheduleId }) => scheduleId)))
    shareRent(
      world,
      services.billingSchedule.getSchedule(billed as never).sourceId as string
    );
  return created.length;
};

export { handoverOperations };
