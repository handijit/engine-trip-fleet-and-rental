import type { JsonValue } from "@handijitcom/data";
import {
  checkExtension,
  CHARGE_KINDS,
  isShortConsumer,
  OUTSIDE_COVER,
  rentalDays,
  SHORT_RENTAL_DAYS,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { EngineError } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Charges } from "../charges";
import { extrasOf, grossOf, isUnderRegulation, rentBasis } from "../contracts";
import type { ContractPrice, ContractRow, Contracts } from "../contracts";
import { discounted, discountOf } from "../discount";
import { accept, id, kurus, reason, wallTime } from "../input";
import { HELD } from "../deposits";
import { PAY_METHODS } from "../money-source";
import type { DepositRules, SourceRef } from "../money-source";
import type { Payments } from "../payments";
import { dropDrafts, invoicedOf, renewDrafts } from "../invoicing";
import { chargeLabel } from "../rental-money";
import { quoteExtras } from "../quote";
import type { TripWorld } from "../world";
import type { Closing } from "./closing";
import { createComparison } from "./compare";
import { refuseBusy, tryQuote } from "./plan";
import { moveSchedule } from "./schedule";
import { shareRent } from "./share";

/** The kinds a return is charged with: a toll or a fine comes from the road. */
const RETURN_KINDS = CHARGE_KINDS.map(({ value }) => value).filter(
  (kind) => !["toll", "toll_violation", "traffic_fine"].includes(kind)
);

/** Runs a part of the closing: its refusal names the fields by the part's own place. */
const under = <Result>(place: string, run: () => Result): Result => {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof EngineError)) throw error;
    throw new EngineError(error.message, error.code, {
      fields: error.fields.map(({ field, message }) => ({
        field: `${place}.${field}`,
        message,
      })),
      details: error.details as Readonly<Record<string, JsonValue>>,
    });
  }
};

/** The return's differences, their charging, and the change of a rental that goes on. */
const returnOperations = (
  world: TripWorld,
  {
    charges,
    closing,
    contracts,
    payments,
  }: {
    readonly charges: Charges;
    readonly closing: Closing;
    readonly contracts: Contracts;
    readonly payments: Payments;
  }
): OperationTable => {
  const { deposits, fleet, operations, services, setting } = world;
  const { compare } = createComparison(world, contracts);

  /**
   * What the list says of the rental until a later end, beside the total agreed by hand: the next
   * extension's difference is counted from it. Without a price for those days what was agreed
   * stands in its place.
   */
  const listPrice = (
    contract: ContractRow,
    endsAt: string,
    agreed: number
  ): ContractPrice => {
    const days = rentalDays(
      contract.starts_at,
      endsAt,
      setting("rental.graceMinutes")
    );
    const extras = quoteExtras(world, contract.price.extras, days);
    const next = tryQuote(world, {
      vehicleClass: contract.price.vehicleClass,
      startsAt: contract.starts_at,
      endsAt,
      extras: [],
    });
    return {
      ...contract.price,
      days,
      ...(next === null
        ? {
            rental: Math.max(
              0,
              agreed - extras.reduce((sum, { amount }) => sum + amount, 0)
            ),
          }
        : { tier: next.tier, rental: next.rental }),
      extras,
    };
  };

  /**
   * The rental's price until another end, before its discount: the list's difference is added to what was agreed. Null:
   * the list has none for its days.
   */
  const extended = (
    contract: ContractRow,
    endsAt: string
  ): { price: ContractPrice; gross: number } | null => {
    const days = rentalDays(
      contract.starts_at,
      endsAt,
      setting("rental.graceMinutes")
    );
    if (contract.kind === "long_term")
      return {
        price: { ...contract.price, days },
        gross: grossOf(contract),
      };
    const extras = contract.price.extras.map(({ extra, qty }) => ({
      extra,
      qty,
    }));
    const request = {
      vehicleClass: contract.price.vehicleClass,
      startsAt: contract.starts_at,
      endsAt,
      extras,
    };
    const next = tryQuote(world, request);
    if (next === null) return null;
    const before = grossOf(contract);
    const agreed =
      contract.price.rental +
      contract.price.extras.reduce((sum, { amount }) => sum + amount, 0);
    return {
      price: {
        vehicleClass: request.vehicleClass,
        days: next.days,
        tier: next.tier,
        rental: next.rental,
        extras: next.extras,
      },
      // The longer rental costs no less, the shorter one no more.
      gross:
        endsAt > contract.ends_at
          ? Math.max(before, before + next.total - agreed)
          : Math.max(0, Math.min(before, before + next.total - agreed)),
    };
  };
  /** The price of another end after the rental's discount: a share is of the new price. */
  const afterDiscount = (contract: ContractRow, gross: number) =>
    discounted(gross, discountOf(contract));
  const checkExtend = (contract: ContractRow, endsAt: string): void => {
    if (contract.status !== "open")
      throw tripError("WRONG_STATUS", "Yalnız kiradaki araç uzatılır.");
    if (endsAt === contract.ends_at)
      throw tripError("INVALID", "Yeni dönüş şimdikiyle aynı.", "endsAt");
    if (endsAt <= contract.starts_at)
      throw tripError("INVALID", "Dönüş alıştan sonra olmalı.", "endsAt");
    const days = rentalDays(
      contract.starts_at,
      endsAt,
      setting("rental.graceMinutes")
    );
    if (
      isUnderRegulation(contract) &&
      !isShortConsumer({ isConsumer: true, days })
    )
      throw tripError(
        "BLOCKED",
        `Uzatmayla kiralama ${String(SHORT_RENTAL_DAYS)} günü geçiyor ve uzun süreli oluyor; iade alıp yeni sözleşme yapın (Kiralama Yön. md. 2, 4).`,
        "endsAt",
        { reason: "longRental" }
      );
    const line = contracts.lastLine(contract.id);
    // A sooner end takes no one's place.
    if (endsAt < line.ends_at) return;
    const vehicleClass = world.record(VEHICLE.id).get(line.vehicle_id)?.[
      "vehicle_class"
    ] as string;
    refuseBusy(
      checkExtension(
        {
          id: line.id,
          vehicleId: line.vehicle_id,
          startsAt: line.starts_at,
          endsAt: line.ends_at,
          isOut: true,
        },
        endsAt,
        fleet.planOf(vehicleClass, { startsAt: line.ends_at, endsAt })
      ),
      true
    );
  };

  const item = z.object({
    kind: z.enum(RETURN_KINDS as [string, ...string[]]),
    amount: kurus,
    note: z.string().trim().max(500).default(""),
    documentNo: z.string().trim().max(60).default(""),
    outsideCover: z
      .enum(["", ...OUTSIDE_COVER.map(({ value }) => value)])
      .default(""),
    /** The vehicle it is of, when it was changed on the way. */
    line: id.optional(),
  });

  type Items = readonly z.infer<typeof item>[];
  /** The return's differences, each a charge on the renter's account. */
  const chargeItems = (contract: ContractRow, items: Items): string[] => {
    const line = contracts.lastLine(contract.id);
    return items.map(
      (
        { line: of = line.id, note, documentNo, outsideCover, ...each },
        index
      ) => {
        const row = contracts.lines.get(of);
        if (row?.["contract_id"] !== contract.id)
          throw tripError("INVALID", "Araç bu kiralamanın değil.", "line");
        const chargeId = charges.add({
          ...each,
          vehicle_id: row["vehicle_id"],
          line_id: of,
          occurred_at: line.returned_at,
          source: "return",
          note,
          document_no: documentNo,
          outside_cover: outsideCover,
        });
        under(`items.${String(index)}`, () => {
          charges.charge(chargeId);
        });
        return chargeId;
      }
    );
  };
  const refOf = (contract: string): SourceRef => ({
    type: TRIP_RECORD_TYPES.contract,
    id: contract,
  });
  /** What of the rent stands on invoices already issued. */
  const issuedRent = (contract: string): number =>
    invoicedOf(world, refOf(contract), true);
  const balanceOf = (account: string): number =>
    services.party.ledger.accountSummary(account as never).balance;
  /** Takes off the rent; answers whom a draft let go of was made out to. */
  const cutRent = (
    contract: ContractRow,
    cut: { readonly amount: number; readonly reason: string }
  ): string | null => {
    if (contract.kind === "long_term")
      throw tripError(
        "INVALID",
        "Uzun dönemde kira gün sayısıyla kendiliğinden kesilir.",
        "rentCut.amount"
      );
    const { rent } = rentBasis(contract);
    if (cut.amount > rent)
      throw tripError(
        "INVALID",
        "İndirim kira bedelini aşamaz.",
        "rentCut.amount"
      );
    const total = contract.total - cut.amount;
    contracts.update(contract.id, {
      total,
      cut_amount: contract.cut_amount + cut.amount,
      price_json: JSON.stringify({
        ...contract.price,
        beforeCut: {
          isManual: contract.price_manual === 1,
          reason: contract.manual_reason,
        },
      } satisfies ContractRow["price"]),
      price_manual: true,
      manual_reason: cut.reason,
    });
    contracts.setDebt(contract, {
      amount: total,
      on: contracts.outDay(contract.id),
      extras: extrasOf(contract),
      reason: cut.reason,
    });
    // Rent paid already and taken off now pays the differences.
    services.party.ledger.settle(contract.account_id as never);
    // A draft written before is of the old rent: the closing prepares it anew, for the same person.
    return dropDrafts(world, refOf(contract.id));
  };

  /** What a cut of the deposit is for, in the words of the account. */
  const cutReason = (ref: SourceRef): string => {
    const kinds = new Map(
      contracts
        .chargesOf(ref.id)
        .map(({ id: charge, kind }) => [charge as string, kind as string])
    );
    return [
      ...new Set(
        (deposits.sourceOf(ref).deposit as DepositRules)
          .debts(ref.id)
          .filter((debt) => contracts.openOf([debt]) > 0)
          .map(({ id: debt }) => {
            const kind = kinds.get(debt);
            return kind === undefined ? "Kira bedeli" : chargeLabel(kind);
          })
      ),
    ].join(", ");
  };
  const heldBy = (ref: SourceRef) =>
    deposits
      .ofSource(ref)
      .filter(({ status }) => HELD.includes(status))
      .map((row) => ({ ...row, left: row.amount - row.captured }));
  /** Takes what is owed from the deposit and gives the rest back; answers the money's movements. */
  const endDeposit = (
    ref: SourceRef,
    { cut, isTold, giveBack, method }: z.infer<typeof depositEnd>,
    yes: readonly string[]
  ): string[] => {
    const movements: (string | null)[] = [];
    let left = cut;
    const why = cut > 0 ? cutReason(ref) : "";
    for (const { id: deposit, left: held } of heldBy(ref)) {
      const part = Math.min(left, held);
      if (part === 0) break;
      movements.push(deposits.capture(deposit, part, why, isTold).movement);
      left -= part;
    }
    if (left > 0)
      throw tripError("INVALID", "Kesinti tutulan teminatı aşıyor.", "amount");
    if (giveBack)
      for (const { id: deposit, kind } of heldBy(ref))
        movements.push(
          deposits.giveBack(deposit, kind === "card_hold" ? null : method, yes)
            .movement
        );
    return movements.filter((movement) => movement !== null);
  };

  const depositEnd = z.object({
    /** What of the renter's debt is taken from it. */
    cut: z.number().int().min(0).default(0),
    /** The renter was told what is cut and why (md. 14/2). */
    isTold: z.boolean().default(false),
    /** The rest goes back now; else it stays held. */
    giveBack: z.boolean().default(false),
    /** How money goes back; null: the way it came. */
    method: z.enum(["cash", "wire_transfer"]).nullable().default(null),
  });

  return operationTable(operations, "rental", {
    "rental.return.compare": operation({
      input: z.object({ contract: id }),
      run: ({ contract: contractId }) => {
        const contract = contracts.need(contractId);
        if (contract.status !== "returned" && contract.status !== "closed")
          throw tripError("WRONG_STATUS", "Önce aracı iade alın.");
        return {
          ...compare(contract),
          /** What of its debt the deposit may be cut for now. */
          depositOwed: deposits.owed(refOf(contractId)),
          issuedRent: issuedRent(contractId),
          /** Of the renter's whole account; below nought, it is theirs. */
          balance: balanceOf(contract.account_id),
        };
      },
    }),
    // Hesabı kapat: the differences, the deposit's cut and return and what is collected are
    // written together or not at all; what is left waits, and the rental closes when nothing is.
    "rental.return.close": operation({
      input: z.object({
        contract: id,
        items: z.array(item).max(100).default([]),
        /** What an early return takes off the rent, with why. */
        rentCut: z.object({ amount: kurus, reason }).nullable().default(null),
        deposit: depositEnd.nullable().default(null),
        collect: z
          .object({ amount: kurus, method: z.enum(PAY_METHODS) })
          .nullable()
          .default(null),
        /** Rent paid already that a cut makes the renter's again, given back now. */
        refund: z
          .object({
            amount: kurus,
            method: z.enum(["cash", "wire_transfer"]),
          })
          .nullable()
          .default(null),
        accept,
      }),
      write: true,
      run: ({
        contract: contractId,
        items,
        rentCut,
        deposit,
        collect,
        refund,
        accept: yes,
      }) => {
        const contract = contracts.need(contractId);
        const isSettled = contract.settled_at !== null;
        if (
          contract.status !== "returned" ||
          (isSettled &&
            (items.length > 0 ||
              rentCut !== null ||
              refund !== null ||
              (deposit === null && collect === null)))
        )
          throw tripError(
            "WRONG_STATUS",
            isSettled
              ? "Bu kiralamanın farkları kapatıldı."
              : "Önce aracı iade alın."
          );
        const ref = refOf(contractId);
        const added = chargeItems(contract, items);
        const recipient = rentCut === null ? null : cutRent(contract, rentCut);
        const { invoice } = isSettled
          ? { invoice: null }
          : closing.settle(contractId, recipient);
        const movements =
          deposit === null
            ? []
            : under("deposit", () => endDeposit(ref, deposit, yes));
        if (collect !== null)
          under("collect", () => {
            if (
              collect.amount >
              contracts.openOf(contracts.debtsOf(contracts.need(contractId)))
            )
              throw tripError(
                "INVALID",
                "Tahsilat kalan borcu aşıyor.",
                "amount"
              );
            movements.push(
              payments.collect({
                customer: null,
                amount: collect.amount,
                how: collect.method,
                ref,
                accept: yes,
              })
            );
          });
        if (refund !== null)
          movements.push(
            under("refund", () =>
              payments.pay({
                customer: contract.account_id,
                amount: refund.amount,
                how: refund.method,
                note: `${contract.code} · kira iadesi`,
                accept: yes,
              })
            )
          );
        closing.finish(contractId);
        const { status, total } = contracts.need(contractId);
        return {
          charges: added,
          invoice,
          papers: movements.map((movement) => payments.paperOf(movement)),
          isClosed: status === "closed",
          /** What an issued invoice says over the rent as it is now. */
          overInvoiced:
            contract.kind === "short"
              ? Math.max(0, issuedRent(contractId) - total)
              : 0,
        };
      },
    }),

    "rental.extend.preview": operation({
      input: z.object({ contract: id, endsAt: wallTime }),
      run: ({ contract: contractId, endsAt }) => {
        const contract = contracts.need(contractId);
        checkExtend(contract, endsAt);
        const graceMinutes = setting("rental.graceMinutes");
        const next = extended(contract, endsAt);
        const total =
          next === null ? null : afterDiscount(contract, next.gross).net;
        return {
          days: rentalDays(contract.starts_at, endsAt, graceMinutes),
          graceMinutes,
          tier: next?.price.tier ?? null,
          /** Null: the list has no price for these days, so the total is typed. */
          gross: next?.gross ?? null,
          /** After the rental's discount. */
          total,
          discount: discountOf(contract),
          difference: total === null ? null : total - contract.total,
        };
      },
    }),
    "rental.extend": operation({
      input: z.object({
        contract: id,
        endsAt: wallTime,
        /** Another price than the list's, before the rental's discount, with why. */
        total: kurus.nullable().default(null),
        manualReason: reason,
      }),
      undo: "Kiralama uzatıldı",
      run: ({ contract: contractId, endsAt, total: asked, manualReason }) => {
        const contract = contracts.need(contractId);
        checkExtend(contract, endsAt);
        if (contract.kind === "long_term" && asked !== null)
          throw tripError(
            "INVALID",
            "Uzun dönemde aylık bedel uzatmayla değişmez.",
            "total"
          );
        const next =
          asked === null
            ? extended(contract, endsAt)
            : { price: listPrice(contract, endsAt, asked), gross: asked };
        if (next === null)
          throw tripError(
            "INVALID",
            "Bu süre için fiyat yok; Fiyatlar'dan yazın ya da yeni tutarı girin.",
            "total"
          );
        const { net: total, columns } = afterDiscount(contract, next.gross);
        const line = contracts.lastLine(contractId);
        contracts.lines.update(line.id, line.version, { ends_at: endsAt });
        contracts.update(contractId, {
          ends_at: endsAt,
          // Brought back to the end it was signed with, it is no longer changed.
          extended_from:
            contract.extended_from === endsAt
              ? null
              : (contract.extended_from ?? contract.ends_at),
          price_json: JSON.stringify(next.price),
          total,
          ...columns,
          ...(asked === null
            ? {}
            : { price_manual: true, manual_reason: manualReason }),
        });
        if (contract.billing_schedule_id === null) {
          contracts.setDebt(contract, {
            amount: total,
            on: contracts.outDay(contractId),
            extras: extrasOf(next),
            reason: asked === null ? "" : manualReason,
          });
        } else {
          moveSchedule(world, contract, {
            last: contracts.lastDay(contract.starts_at, endsAt),
            why: "Dönüş günü değişti",
          });
        }
        // Another end shares it otherwise, for the same price too.
        shareRent(world, contractId);
        if (contract.kind === "short")
          renewDrafts(world, refOf(contractId), contract.account_id);
        return { total, difference: total - contract.total };
      },
    }),
  });
};

export { returnOperations };
