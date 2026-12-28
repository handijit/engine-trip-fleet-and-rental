import { createStore } from "@handijitcom/data/sqlite";
import type { ObjectId, ReadingId } from "@handijitcom/domain-asset";
import {
  checkAvailability,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Charges } from "../charges";
import { extrasOf } from "../contracts";
import type {
  ContractRow,
  Contracts,
  HandoverRow,
  LineRow,
} from "../contracts";
import { id } from "../input";
import { dropDrafts } from "../invoicing";
import type { SourceRef } from "../money-source";
import { aroundMoney } from "../payments";
import { TRIP_TABLE } from "../schema";
import type { TripWorld } from "../world";
import { refuseBusy } from "./plan";
import { moveSchedule, saveSchedule } from "./schedule";
import { shareRent } from "./share";

/**
 * A handover written by mistake is taken back, the last one first: the rental stands as it stood
 * before it. What it wrote to the account goes off today, so the days before keep their figures;
 * the money that was taken stays with the rental.
 */
const takeBackOperations = (
  world: TripWorld,
  {
    charges,
    contracts,
  }: { readonly charges: Charges; readonly contracts: Contracts }
): OperationTable => {
  const { cards, clock, data, deposits, fleet, hooks, operations, services } =
    world;
  const { assets, billingSchedule, cars, invoices } = services;
  const vehicles = createStore(data, TRIP_TABLE.vehicle);

  const isIssued = (origin: SourceRef): boolean =>
    invoices
      .liveInvoices({ origin: origin as never })
      .some(({ finalizedAt }) => finalizedAt !== null);
  const refuse = (message: string, reason: string): never => {
    throw tripError("BLOCKED", message, undefined, { reason });
  };

  /** Takes off a look at a vehicle: its slip, its km and the damage written on it. */
  const removeLook = (line: LineRow, slip: HandoverRow, why: string): void => {
    const objectId = cards.keysOf(line.vehicle_id).objectId as ObjectId;
    const source = { type: TRIP_RECORD_TYPES.handover, id: slip.id };
    const marks = cars.damage
      .list({ objectId: objectId as never, withClosed: true })
      .filter((mark) => mark.source.id === slip.id);
    if (marks.some(({ closedBy }) => closedBy === "repair"))
      refuse(
        "Bu belgede yazılan hasar onarılmış; önce aracın sayfasından onarımı geri alın.",
        "damageRepaired"
      );
    // A slip that was given is final while it stands; what was printed of it stays as it is.
    contracts.handovers.remove(slip.id, slip.version);
    for (const { id: mark, version } of marks)
      cars.damage.remove(source, mark, version);
    const reading = data.db
      .prepare(
        `SELECT id FROM asset_meter_reading WHERE source_type = ? AND source_id = ? AND kind = 'reading'
         ORDER BY created_at DESC, id DESC LIMIT 1`
      )
      .get(source.type, source.id) as { id: string };
    assets.meters.void(reading.id as ReadingId, why);
  };
  /** The police are not told of what did not happen; what they were told already stays. */
  const removeNotice = (line: string, kind: "end" | "start"): void => {
    for (const notice of contracts.notices.list({
      where: "line_id = ? AND kind = ? AND status = 'pending'",
      params: [line, kind],
    }))
      contracts.notices.remove(
        notice["id"] as string,
        notice["version"] as number
      );
  };

  const takeBackOut = (contract: ContractRow): void => {
    const lines = contracts.linesOf(contract.id);
    const [line] = lines as [LineRow];
    if (lines.length > 1)
      refuse(
        "Yolda araç değiştirilmiş; bu teslim geri alınmaz. Aracı iade alıp hesabı kapatın.",
        "swapped"
      );
    const debts = contracts.debtsOf(contract);
    if (debts.some(isIssued))
      refuse("Faturası kesilmiş; önce faturayı iptal edin.", "invoiced");
    if (debts.some(({ type }) => type === TRIP_RECORD_TYPES.chargeback))
      refuse(
        "Bu kiralamaya ceza, geçiş ya da masraf yansıtılmış; önce ondan vazgeçin.",
        "charged"
      );
    const ref = { type: TRIP_RECORD_TYPES.contract, id: contract.id };
    if (deposits.ofSource(ref).some(({ captured }) => captured > 0))
      refuse(
        "Teminattan kesinti yapılmış; önce Hesap sekmesinden kesintiyi geri alın.",
        "depositCut"
      );
    for (const debt of debts) dropDrafts(world, debt);
    if (contract.billing_schedule_id === null)
      contracts.setDebt(contract, {
        amount: 0,
        on: clock.today(),
        extras: 0,
        reason: null,
        isTakenBack: true,
      });
    else {
      for (const { type, id: debt } of debts)
        if (type !== TRIP_RECORD_TYPES.contract)
          billingSchedule.reverseAccrual(
            debt as never,
            "Teslim geri alındı",
            clock.today()
          );
      // It waits with the months it had, so that the days before keep them.
      saveSchedule(world, contract, { status: "paused" });
    }
    removeLook(
      line,
      contracts.handoverOf(line.id, "out") as HandoverRow,
      "Teslim geri alındı"
    );
    removeNotice(line.id, "start");
    contracts.lines.update(line.id, line.version, {
      status: "reserved",
      starts_at: contract.starts_at,
    });
    contracts.update(contract.id, { status: "draft", extended_from: null });
  };

  /**
   * The rent before the closing took something off it: the debt that stood as the vehicle came
   * back. Null: nothing was taken off.
   */
  const rentBeforeCut = (contract: string, slip: string): number | null =>
    (
      data.db
        .prepare(
          `SELECT m.amount AS amount FROM party_movement m
           JOIN party_movement r ON r.id = m.reversed_by
           WHERE m.source_type = '${TRIP_RECORD_TYPES.contract}' AND m.source_id = ?
             AND m.side = 'debit' AND m.reversal_of IS NULL AND m.id < ? AND r.id > ?
           ORDER BY m.id DESC LIMIT 1`
        )
        .get(contract, slip, slip) as { amount: number } | undefined
    )?.amount ?? null;
  const restoreRent = (contract: ContractRow, slip: string): void => {
    const total = rentBeforeCut(contract.id, slip);
    if (total === null) return;
    const extras = extrasOf(contract);
    const isManual = total !== contract.price.rental + extras;
    const reasons = (
      JSON.parse(
        contracts.contracts.require(contract.id)["rent_json"] as string
      ) as { readonly reason: string }[]
    ).map(({ reason }) => reason);
    const reason = isManual
      ? (reasons.findLast(
          (each) => each !== "" && each !== contract.manual_reason
        ) ?? contract.manual_reason)
      : "";
    contracts.update(contract.id, {
      total,
      price_manual: isManual,
      manual_reason: reason,
    });
    const [first] = contracts.linesOf(contract.id) as [LineRow];
    const { at } = contracts.handoverOf(first.id, "out") as HandoverRow;
    contracts.setDebt(contract, {
      amount: total,
      on: at.slice(0, 10),
      extras,
      reason: reason === "" ? null : reason,
    });
  };

  const takeBackIn = (contract: ContractRow): void => {
    const line = contracts.lastLine(contract.id);
    const slip = contracts.handoverOf(line.id, "in") as HandoverRow;
    const vehicle = vehicles.require(line.vehicle_id);
    if (["sold", "out_of_service"].includes(vehicle["status"] as string))
      refuse("Araç artık filoda değil; iade geri alınmaz.", "vehicleGone");
    if (
      contracts.lines.list({
        where: "vehicle_id = ? AND status = 'out'",
        params: [line.vehicle_id],
      }).length > 0
    )
      refuse(
        "Araç bu arada başka bir kiralamaya teslim edilmiş; önce onun teslimini geri alın.",
        "vehicleOut"
      );
    const asked = contracts
      .chargesOf(contract.id)
      .filter(
        ({ source, status }) => source === "return" && status !== "waived"
      )
      .map((row) => row["id"] as string);
    const askedRefs = asked.map((charge) => ({
      type: TRIP_RECORD_TYPES.chargeback,
      id: charge,
    }));
    if (askedRefs.some(isIssued))
      refuse(
        "İade farklarının faturası kesilmiş; önce faturayı iptal edin.",
        "invoiced"
      );
    // What the return found wrong with it goes off with the return.
    if (vehicle["status"] !== "available")
      vehicles.update(line.vehicle_id, vehicle["version"] as number, {
        status: "available",
        status_note: "",
        status_until: null,
      });
    const startsAt = world.wallNow();
    if (startsAt < line.ends_at) {
      const vehicleClass = world.record(VEHICLE.id).get(line.vehicle_id)?.[
        "vehicle_class"
      ] as string;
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
    }
    for (const debt of [...contracts.debtsOf(contract), ...askedRefs])
      dropDrafts(world, debt);
    for (const charge of asked) charges.waive(charge, "İade geri alındı");
    restoreRent(contract, slip.id);
    removeLook(line, slip, "İade geri alındı");
    removeNotice(line.id, "end");
    contracts.lines.update(line.id, line.version, {
      status: "out",
      returned_at: null,
    });
    contracts.update(contract.id, {
      status: "open",
      settled_at: null,
      closed_at: null,
    });
    if (contract.billing_schedule_id !== null)
      moveSchedule(world, contract, {
        last: contracts.lastDay(contract.starts_at, contract.ends_at),
        why: "İade geri alındı",
      });
    shareRent(world, contract.id);
  };

  return operationTable(operations, "rental", {
    // The kind says which one the user saw: what changed meanwhile is not taken back unseen.
    "rental.handover.reverse": operation({
      input: z.object({ contract: id, kind: z.enum(["out", "in"]) }),
      write: true,
      run: ({ contract: contractId, kind }) => {
        const contract = contracts.need(contractId);
        const isOut = contract.status === "open";
        const isBack = ["returned", "closed"].includes(contract.status);
        if (kind === "out" ? !isOut : !isBack)
          throw tripError(
            "WRONG_STATUS",
            kind === "out"
              ? "Bu kiralamanın aracı kirada değil."
              : "Bu kiralamanın aracı iade alınmamış."
          );
        aroundMoney(hooks, contract.account_id, () => {
          if (kind === "out") takeBackOut(contract);
          else takeBackIn(contract);
        });
      },
    }),
  });
};

export { takeBackOperations };
