import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  heldUntil,
  NOTICE_KINDS,
  RESERVATION,
  TRIP_RECORD_TYPES,
  tripError,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { addDays } from "@handijitcom/date";
import { formatPlate } from "@handijitcom/domain-vehicle";
import { z } from "zod";

import type { Charges } from "../charges";
import type { Contracts, HandoverRow } from "../contracts";
import type { TodayItem } from "../hooks";
import { id } from "../input";
import {
  bookedOf,
  isReservationRegulated,
  registerRentalMoney,
} from "../rental-money";
import type { Payments } from "../payments";
import { createClosing } from "../rental/closing";
import { contractOperations, COPY_MISSING_STATUS } from "../rental/contract";
import { handoverOperations } from "../rental/handover";
import { planOperations } from "../rental/plan";
import { reservationOperations } from "../rental/reservations";
import { returnOperations } from "../rental/return";
import { takeBackOperations } from "../rental/take-back";
import { plateSql } from "../vehicle-card";
import type { TripWorld } from "../world";
import { EVERY_ROW } from "../search";
import { dayText, momentText } from "../day-text";

const LINE = `SELECT l.id AS id, l.contract_id AS contract, l.starts_at AS startsAt,
    l.ends_at AS endsAt, l.status AS status, t.code AS code, n.name AS name,
    (SELECT ${plateSql("o.code")} FROM trip_vehicle v JOIN asset_object o ON o.id = v.object_id
      WHERE v.id = l.vehicle_id) AS plate
  FROM trip_rental_line l JOIN trip_rental_contract t ON t.id = l.contract_id
  JOIN party_account a ON a.id = t.account_id JOIN party_contact n ON n.id = a.contact_id
  WHERE l.deleted_at IS NULL`;
type Line = {
  readonly id: string;
  readonly contract: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: string;
  readonly code: string;
  readonly name: string;
  readonly plate: string;
};

/** `rental`: the plan, the reservations, the contracts, the handovers and what a return leaves. */
const rentalModule = (
  world: TripWorld,
  contracts: Contracts,
  charges: Charges,
  payments: Payments
): OperationTable => {
  const { clock, data, hooks, operations, services, wallNow } = world;
  registerRentalMoney(world, contracts);
  const closing = createClosing(world, contracts);

  const linesWhere = (where: string, ...params: string[]): Line[] =>
    data.db
      .prepare(`${LINE} AND ${where} ORDER BY l.starts_at, l.id`)
      .all(...params) as Line[];
  /** The rentals whose vehicle leaves until the end of a day. */
  const leaving = (today: string): Line[] =>
    linesWhere("l.status = 'reserved' AND l.starts_at < ?", addDays(today, 1));
  const outside = (): Line[] => linesWhere("l.status = 'out'");
  const waitingNotices = () =>
    data.db
      .prepare(
        `SELECT s.id AS id, s.kind AS kind, s.contract_id AS contract, t.code AS code
         FROM trip_rental_notice s JOIN trip_rental_contract t ON t.id = s.contract_id
         WHERE s.status = 'pending' AND s.deleted_at IS NULL ORDER BY s.created_at, s.id`
      )
      .all() as { id: string; kind: string; contract: string; code: string }[];
  const reservationsWhere = (filters: Record<string, unknown>) =>
    world.record(RESERVATION.id).list({
      search: "",
      filters: filters as never,
      sort: { field: "pickup_at", direction: "asc" },
      offset: 0,
      limit: EVERY_ROW,
    }).rows;

  /** The reservations that ended with money taken for them: they pile up, those are few. */
  const paidAndEnded = () =>
    (
      data.db
        .prepare(
          `SELECT t.id AS id FROM trip_reservation t
           WHERE t.status IN ('cancelled','no_show') AND t.deleted_at IS NULL AND EXISTS (
             SELECT 1 FROM treasury_movement m WHERE m.source_type = '${TRIP_RECORD_TYPES.reservation}'
               AND m.source_id = t.id AND m.kind = 'down_payment' AND m.deleted_at IS NULL
               AND m.reversal_of IS NULL AND m.reversed_by IS NULL)
           ORDER BY t.pickup_at, t.id`
        )
        .all() as { id: string }[]
    ).map(({ id: ended }) => {
      return world.record(RESERVATION.id).get(ended) as RecordServiceRow;
    });

  /** The rentals not closed yet whose renter lacks a copy: one line, with their list when many. */
  const paperItems = (): TodayItem[] => {
    const waiting = data.db
      .prepare(
        `SELECT t.id AS id, t.code AS code, group_concat(DISTINCT h.kind) AS kinds
         FROM trip_rental_contract t JOIN trip_rental_line l ON l.contract_id = t.id
         JOIN trip_handover h ON h.line_id = l.id
         WHERE ${COPY_MISSING_STATUS} AND t.deleted_at IS NULL AND l.deleted_at IS NULL
           AND h.given_as = '' AND h.deleted_at IS NULL
         GROUP BY t.id ORDER BY t.starts_at, t.id`
      )
      .all() as { id: string; code: string; kinds: string }[];
    const [first] = waiting;
    if (first === undefined) return [];
    const names = { in: "İade belgesi", out: "Teslim belgesi" };
    return [
      waiting.length === 1
        ? {
            group: "papers",
            id: `papers:${first.id}`,
            record: first.id,
            title: first.code,
            text: `${names[first.kinds as "in" | "out"] ?? "Teslim ve iade belgesi"} kiracıya verilmedi`,
            due: null,
            isList: true,
          }
        : {
            group: "papers",
            id: "papers:all",
            record: "all",
            title: `${waiting.length.toLocaleString("tr")} kiralamada belge verilmedi`,
            text: "",
            due: null,
            isList: true,
          },
    ];
  };

  hooks.today.push((today) => {
    const out = outside();
    const going = leaving(today);
    const notices = waitingNotices();
    const now = wallNow();
    const lineItem = (
      line: Line,
      group: string,
      text: string,
      due: string
    ): TodayItem => ({
      group,
      id: line.id,
      record: line.contract,
      title: `${line.plate} · ${line.name}`,
      text,
      due,
    });
    const items: TodayItem[] = [
      ...out
        .filter(({ endsAt }) => endsAt < addDays(today, 1))
        .map((line) =>
          line.endsAt < now
            ? lineItem(
                line,
                "overdue",
                `Dönüşü ${momentText(line.endsAt)} idi`,
                line.endsAt
              )
            : lineItem(
                line,
                "returning",
                `Bugün ${line.endsAt.slice(11)} dönecek`,
                line.endsAt
              )
        ),
      ...going.map((line) =>
        lineItem(
          line,
          "leaving",
          line.startsAt < now
            ? `Teslimi ${momentText(line.startsAt)} idi`
            : `Bugün ${line.startsAt.slice(11)} teslim edilecek`,
          line.startsAt
        )
      ),
      ...reservationsWhere({ open: true })
        .filter((row) => (row["pickup_at"] as string) < addDays(today, 1))
        .map((row): TodayItem => {
          const isHeld =
            !isReservationRegulated(world, row) ||
            now < heldUntil(bookedOf(row));
          const isPast = (row["pickup_at"] as string) < now;
          return {
            group: "reservations",
            id: row.id,
            record: row.id,
            title: row["title"] as string,
            text: isPast
              ? isHeld
                ? `Alışı ${momentText(row["pickup_at"] as string)} idi`
                : "Gelmedi, bekleme süresi doldu"
              : `Bugün ${(row["pickup_at"] as string).slice(11)} alacak`,
            due: row["pickup_at"] as string,
          };
        }),
      ...reservationsWhere({ "plate-missing": true }).map((row): TodayItem => ({
        group: "plates",
        id: `plate:${row.id}`,
        record: row.id,
        title: row["title"] as string,
        text: `Plakası atanmamış, alış ${momentText(row["pickup_at"] as string)}`,
        due: row["pickup_at"] as string,
      })),
      // What was paid for a reservation that ended goes back within seven days (md. 11).
      ...paidAndEnded().flatMap((row): TodayItem[] => {
        const customer = row["customer"] as string | null;
        // An earlier version let the renter's card be taken off a reservation that was paid for.
        if (customer === null) return [];
        const { balance } = services.party.ledger.accountSummary(
          customer as never
        );
        if (balance >= 0) return [];
        const back = addDays(row["cancelled_on"] as string, 7);
        return [
          {
            group: "refunds",
            id: `refund:${row.id}`,
            record: customer,
            title: row["title"] as string,
            text: `Ödediği tutar en geç ${dayText(back)} iade edilir`,
            amount: -balance,
            due: back,
          },
        ];
      }),
      ...paperItems(),
      ...notices.map(({ id: notice, kind, contract, code }): TodayItem => ({
        group: "notices",
        id: notice,
        record: contract,
        title: code,
        text: `${noticeName(kind)} bekliyor`,
        due: null,
      })),
    ];
    return {
      figures: {
        leavingToday: going.length,
        returningToday: out.filter(
          ({ endsAt }) => endsAt >= now && endsAt < addDays(today, 1)
        ).length,
        overdue: out.filter(({ endsAt }) => endsAt < now).length,
        pendingNotices: notices.length,
      },
      items,
    };
  });

  /** What is typed into the police's rental screen, line by line, to be copied. */
  const noticeText = (noticeId: string): string => {
    const notice = contracts.notices.get(noticeId);
    if (notice === undefined)
      throw tripError("NOT_FOUND", "Bildirim bulunamadı.");
    const contract = contracts.need(notice["contract_id"] as string);
    const line = contracts.lines.require(notice["line_id"] as string);
    const { objectId } = world.cards.keysOf(line["vehicle_id"] as string);
    const card = world.cards.profile(objectId);
    const out = contracts.handoverOf(
      line["id"] as string,
      "out"
    ) as HandoverRow;
    const back = contracts.handoverOf(line["id"] as string, "in");
    return [
      noticeName(notice["kind"] as string),
      `Plaka: ${formatPlate(card.plate)}`,
      `Araç: ${card.make} ${card.model}`,
      `Sözleşme no: ${contract.code}`,
      ...contracts
        .driversOf(contract.id)
        .map(
          (driver) =>
            `${driver.role === "renter" ? "Sürücü" : "Ek sürücü"}: ${driverName(world, driver.contact_id)}, kimlik no ${driver.id_no}, ehliyet no ${driver.licence_no}`
        ),
      `Teslim: ${momentText(out.at)}`,
      ...(back === null
        ? [`Planlanan dönüş: ${momentText(contract.ends_at)}`]
        : [`Dönüş: ${momentText(back.left_at ?? back.at)}`]),
    ].join("\n");
  };

  return {
    ...planOperations(world),
    ...reservationOperations(world, contracts, payments),
    ...contractOperations(world, contracts, payments),
    ...handoverOperations(world, contracts, closing),
    ...returnOperations(world, { charges, closing, contracts, payments }),
    ...takeBackOperations(world, { charges, contracts }),
    ...operationTable(operations, "rental", {
      "rental.notice.text": operation({
        input: z.object({ notice: id }),
        run: ({ notice }) => ({ text: noticeText(notice) }),
      }),
      "rental.notice.markManual": operation({
        input: z.object({
          notices: z.array(id).min(1).max(500),
          reference: reference.default(""),
        }),
        undo: "Bildirim yapıldı işaretlendi",
        run: ({ notices, reference }) => {
          for (const each of notices) {
            const row = contracts.notices.get(each);
            if (row === undefined)
              throw tripError("NOT_FOUND", "Bildirim bulunamadı.");
            if (row["status"] === "pending")
              contracts.notices.update(each, row["version"] as number, {
                status: "manual_done",
                done_at: clock.now(),
                reference,
              });
          }
        },
      }),
      /** The number the user's own screen gave, written or put right later. */
      "rental.notice.reference": operation({
        input: z.object({ notice: id, reference }),
        undo: "Takip no yazıldı",
        run: (input) => {
          const row = contracts.notices.get(input.notice);
          if (row === undefined)
            throw tripError("NOT_FOUND", "Bildirim bulunamadı.");
          if (row["status"] === "pending")
            throw tripError(
              "WRONG_STATUS",
              "Önce bildirimi yapıldı olarak yazın."
            );
          contracts.notices.update(input.notice, row["version"] as number, {
            reference: input.reference,
          });
        },
      }),
    }),
  };
};

/** What the notice was given in the user's own KABİS screen. */
const reference = z.string().trim().max(60);

const noticeName = (kind: string): string =>
  NOTICE_KINDS.find(({ value }) => value === kind)?.label as string;

/** A person's name by the card. */
const driverName = (
  { services }: Pick<TripWorld, "services">,
  contact: string
): string => services.party.contacts.get(contact as never)?.name as string;

export { driverName, rentalModule };
