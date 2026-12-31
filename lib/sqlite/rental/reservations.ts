import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { createSequences } from "@handijitcom/data/sqlite";
import { uniqueKey } from "@handijitcom/data";
import type { AccountId } from "@handijitcom/domain-party";
import type { Kurus } from "@handijitcom/decimal";
import {
  cancelCut,
  checkAvailability,
  heldUntil,
  noShowCut,
  RESERVATION,
  tripError,
  TRIP_RECORD_TYPES,
  VEHICLE,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Contracts } from "../contracts";
import { columnsOf, discounted, discountInput, discountOf } from "../discount";
import { accept, id, reason } from "../input";
import { money } from "../money";
import { bookedOf, isReservationRegulated } from "../rental-money";
import { plateSql } from "../vehicle-card";
import { keepPayer, takenFor } from "../own-money";
import type { Payments } from "../payments";
import type { TripWorld } from "../world";
import { refuseBusy, tryQuote } from "./plan";
import { TRIP_TABLE } from "../schema";

const OPEN = "('pending', 'confirmed')";
const PLATE = `(SELECT ${plateSql("o.code")} FROM trip_vehicle v JOIN asset_object o ON o.id = v.object_id
  WHERE v.id = t.vehicle_id)`;
const TITLE = `(SELECT TRIM(p.make || ' ' || p.model) FROM trip_vehicle v
  JOIN vehicle_profile p ON p.object_id = v.object_id AND p.deleted_at IS NULL WHERE v.id = t.vehicle_id)`;
const CLASS =
  "(SELECT c.name FROM trip_vehicle_class c WHERE c.id = t.class_id)";

const reservationRecord = (world: TripWorld): RecordService => {
  const { data, fleet } = world;
  const sequences = createSequences(data);
  return tableRecord(data, {
    table: TRIP_TABLE.reservation,
    select: `t.code AS code, t.contact_name AS contact_name, NULLIF(t.phone_e164, '') AS phone,
      t.account_id AS customer, NULLIF(t.contact_id_no, '') AS contact_id_no,
      NULLIF(t.contact_email, '') AS contact_email,
      NULLIF(t.additional_driver, '') AS additional_driver, t.class_id AS vehicle_class,
      t.vehicle_id AS vehicle, t.pickup_at AS pickup_at, t.return_at AS return_at,
      NULLIF(t.pickup_place, '') AS pickup_place, NULLIF(t.return_place, '') AS return_place,
      t.channel AS channel, t.status AS status, t.quoted_total AS quoted_total,
      t.quoted_total + t.discount_amount AS quoted_gross, t.discount_kind AS discount_kind,
      t.discount_value AS discount_value, t.discount_amount AS discount_amount,
      NULLIF(t.note, '') AS note, t.contact_name || ' · ' || t.code AS title,
      COALESCE(${PLATE}, ${CLASS}) AS vehicle_name, ${TITLE} AS vehicle_title, t.contract_id AS contract,
      NULLIF(t.cancel_reason, '') AS cancel_reason, t.cancelled_on AS cancelled_on,
      t.price_json AS price_json, t.status IN ${OPEN} AS is_open,
      t.status IN ${OPEN} AND t.vehicle_id IS NULL AS is_plate_missing`,
    booleans: ["is_open", "is_plate_missing"],
    read: ({ id: reservation, is_open: isOpen, quoted_total: total }) => {
      const paid = paidFor(world, reservation);
      return {
        paid,
        // One that ended or became a rental asks for nothing itself.
        left:
          total === null
            ? null
            : isOpen === true || isOpen === 1
              ? Math.max(0, (total as number) - paid)
              : 0,
      };
    },
    name: "t.pickup_at",
    sorts: { code: "t.code", return_at: "t.return_at" },
    filters: {
      status: "t.status",
      open: (value) => ({
        sql: `t.status ${value === true ? "IN" : "NOT IN"} ${OPEN}`,
        params: [],
      }),
      "plate-missing": (value) => ({
        sql: `(t.status IN ${OPEN} AND t.vehicle_id IS NULL) = ${value === true ? "1" : "0"}`,
        params: [],
      }),
      "vehicle-class": "t.class_id",
      customer: "t.account_id",
    },
    write: ({ value, previous }) => {
      if (previous !== null && previous["is_open"] !== true)
        throw tripError(
          "WRONG_STATUS",
          "Sözleşmesi yapılan ya da biten rezervasyon değişmez."
        );
      const vehicleClass = value("vehicle_class") as string;
      const vehicle = value("vehicle") as string | null;
      const startsAt = value("pickup_at") as string;
      const endsAt = value("return_at") as string;
      if (
        vehicle !== null &&
        world.record(VEHICLE.id).get(vehicle)?.["vehicle_class"] !==
          vehicleClass
      )
        throw tripError(
          "INVALID",
          "Bu plaka seçilen sınıfta değil.",
          "vehicle"
        );
      const customer = value("customer") as string | null;
      if (previous !== null)
        keepPayer(
          world,
          [{ type: TRIP_RECORD_TYPES.reservation, id: previous.id }],
          customer,
          "customer"
        );
      refuseBusy(
        checkAvailability(
          {
            vehicleId: vehicle,
            startsAt,
            endsAt,
            ...(previous === null ? {} : { except: previous.id }),
          },
          fleet.planOf(vehicleClass, { startsAt, endsAt })
        ),
        vehicle !== null
      );
      const quote = tryQuote(world, {
        vehicleClass,
        startsAt,
        endsAt,
        extras: [],
      });
      const { net, columns } = discounted(
        quote?.total ?? 0,
        previous === null ? null : discountOf(columnsOf(previous))
      );
      const code =
        (previous?.["code"] as string | undefined) ??
        sequences.next("trip.reservation", { prefix: "RZ-", width: 6 }).text;
      return {
        code,
        code_key: uniqueKey(code),
        status: previous?.["status"] ?? "pending",
        account_id: customer,
        contact_name: value("contact_name"),
        phone_e164: value("phone"),
        contact_id_no: value("contact_id_no") ?? "",
        contact_email: value("contact_email") ?? "",
        additional_driver: value("additional_driver") ?? "",
        class_id: vehicleClass,
        vehicle_id: vehicle,
        pickup_at: startsAt,
        return_at: endsAt,
        pickup_place: value("pickup_place") ?? "",
        return_place: value("return_place") ?? "",
        channel: value("channel"),
        quoted_total: quote === null ? null : net,
        ...columns,
        price_json: JSON.stringify(
          quote === null
            ? {}
            : { days: quote.days, tier: quote.tier, rental: quote.rental }
        ),
        note: value("note") ?? "",
      };
    },
    canRemove: (row) => {
      if (row["is_open"] !== true || paidFor(world, row.id) > 0)
        throw tripError(
          "CONFLICT",
          "Ödemesi alınan ya da biten rezervasyon silinmez; iptal edin."
        );
    },
  });
};

/** What was taken for a reservation beforehand. */
const paidFor = (
  world: Pick<TripWorld, "data" | "services">,
  reservation: string
): number =>
  takenFor(world, [{ type: TRIP_RECORD_TYPES.reservation, id: reservation }]);

/** A reservation's end without a rental: what may be kept of what was paid. */
const reservationOperations = (
  world: TripWorld,
  { reservations }: Contracts,
  payments: Payments
): OperationTable => {
  const { bridge, clock, fleet, operations, services, wallNow } = world;
  const { ledger } = services.party;

  const need = (reservation: string): RecordServiceRow => {
    const row = world.record(RESERVATION.id).get(reservation);
    if (row === null) throw tripError("NOT_FOUND", "Rezervasyon bulunamadı.");
    return row;
  };
  const needOpen = (reservation: string): RecordServiceRow => {
    const row = need(reservation);
    if (row["is_open"] !== true)
      throw tripError("WRONG_STATUS", "Bu rezervasyon zaten kapanmış.");
    return row;
  };
  /** The most that may be kept, by the regulation or of what was paid. */
  const mostOf = (
    row: RecordServiceRow,
    kind: "cancelled" | "no_show"
  ): number => {
    const paid = paidFor(world, row.id);
    if (!isReservationRegulated(world, row)) return paid;
    const booked = bookedOf(row);
    return Math.min(
      paid,
      kind === "cancelled" ? cancelCut(booked, wallNow()) : noShowCut(booked)
    );
  };
  const end = (
    kind: "cancelled" | "no_show",
    {
      reservation,
      reason: why,
      cut,
      giveBack,
      accept: yes,
    }: {
      reservation: string;
      reason: string;
      cut: number;
      giveBack: boolean;
      accept: string[];
    }
  ): void => {
    const row = needOpen(reservation);
    if (
      kind === "no_show" &&
      isReservationRegulated(world, row) &&
      wallNow() < heldUntil(bookedOf(row))
    )
      throw tripError(
        "BLOCKED",
        "Araç kiracıyı bekleme süresinde; süre dolmadan “Gelmedi” yazılmaz (Kiralama Yön. md. 11/8).",
        undefined,
        { reason: "stillHeld", until: heldUntil(bookedOf(row)) }
      );
    const most = mostOf(row, kind);
    if (cut > most)
      throw tripError(
        "INVALID",
        `Kesinti en çok ${money(most)} olabilir.`,
        "cut"
      );
    const ref = { type: TRIP_RECORD_TYPES.reservation, id: reservation };
    const left = paidFor(world, reservation) - cut;
    const give = payments.giverOf([ref]);
    if (cut > 0)
      ledger.setSourceDebt({
        accountId: row["customer"] as AccountId,
        sourceType: TRIP_RECORD_TYPES.reservation,
        sourceId: reservation,
        amount: cut as Kurus,
        date: clock.today(),
        dueOn: clock.today(),
        reference: row["code"] as string,
      });
    reservations.update(reservation, row.version, {
      status: kind,
      cancel_reason: why,
      cancelled_on: clock.today(),
    });
    if (giveBack && left > 0)
      give({
        customer: row["customer"] as string,
        amount: left,
        note: `${row["code"] as string} · iptal iadesi`,
        accept: yes,
      });
  };
  const ending = z.object({
    reservation: id,
    reason,
    cut: z.number().int().min(0).default(0),
    /** What is not kept goes back now; else it stays on the customer's account. */
    giveBack: z.boolean().default(false),
    accept,
  });

  return {
    ...bridge(RESERVATION, reservationRecord(world)),
    ...operationTable(operations, "rental", {
      "rental.reservation.confirm": operation({
        input: z.object({ reservation: id }),
        undo: "Rezervasyon kesinleşti",
        run: ({ reservation }) => {
          const { status, version } = needOpen(reservation);
          if (status !== "pending")
            throw tripError("WRONG_STATUS", "Rezervasyon zaten kesin.");
          reservations.update(reservation, version, { status: "confirmed" });
        },
      }),
      "rental.reservation.discount": operation({
        input: z.object({ reservation: id, discount: discountInput }),
        undo: "İskonto değişti",
        run: ({ reservation, discount }) => {
          const row = need(reservation);
          if (row["is_open"] !== true)
            throw tripError(
              "BLOCKED",
              row["status"] === "converted"
                ? "Sözleşmesi yapıldı; iskontoyu kiralamada değiştirin."
                : "İptal edilen ya da gelinmeyen rezervasyonun iskontosu değişmez.",
              "discount"
            );
          if (row["quoted_gross"] === null)
            throw tripError(
              "INVALID",
              "Rezervasyonun fiyatı yok; Fiyatlar'a bu sınıfın fiyatını yazın.",
              "discount"
            );
          const { net, columns } = discounted(
            row["quoted_gross"] as number,
            discount,
            true
          );
          reservations.update(reservation, row.version, {
            quoted_total: net,
            ...columns,
          });
          return { total: net, discount: columns.discount_amount };
        },
      }),
      // What the dialog of an ending offers: what was paid and what of it may be kept.
      "rental.reservation.ending": operation({
        input: z.object({ reservation: id }),
        run: ({ reservation }) => {
          const row = needOpen(reservation);
          return {
            paid: paidFor(world, reservation),
            cancel: mostOf(row, "cancelled"),
            noShow: mostOf(row, "no_show"),
            heldUntil: isReservationRegulated(world, row)
              ? heldUntil(bookedOf(row))
              : null,
          };
        },
      }),
      "rental.reservation.cancel": operation({
        input: ending,
        write: true,
        run: (input) => {
          end("cancelled", input);
        },
      }),
      "rental.reservation.noShow": operation({
        input: ending,
        write: true,
        run: (input) => {
          end("no_show", input);
        },
      }),
      // Ended by mistake: it waits for the renter again; what was given back stays given. One that
      // holds no money is confirmed anew: whether it was before is not kept.
      "rental.reservation.reopen": operation({
        input: z.object({ reservation: id }),
        write: true,
        run: ({ reservation }) => {
          const row = need(reservation);
          if (!["cancelled", "no_show"].includes(row["status"] as string))
            throw tripError("WRONG_STATUS", "Bu rezervasyon iptal edilmemiş.");
          const startsAt = row["pickup_at"] as string;
          const endsAt = row["return_at"] as string;
          const vehicleClass = row["vehicle_class"] as string;
          refuseBusy(
            checkAvailability(
              {
                vehicleId: row["vehicle"] as string | null,
                startsAt,
                endsAt,
                except: reservation,
              },
              fleet.planOf(vehicleClass, { startsAt, endsAt })
            ),
            row["vehicle"] !== null
          );
          if (row["customer"] !== null)
            ledger.removeSourceDebt({
              accountId: row["customer"] as AccountId,
              sourceType: TRIP_RECORD_TYPES.reservation,
              sourceId: reservation,
              reversedOn: clock.today(),
            });
          reservations.update(reservation, row.version, {
            status: paidFor(world, reservation) > 0 ? "confirmed" : "pending",
            cancel_reason: "",
            cancelled_on: null,
          });
        },
      }),
    }),
  };
};

export { paidFor, reservationOperations };
