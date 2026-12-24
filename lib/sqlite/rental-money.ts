import type { AccountId } from "@handijitcom/domain-party";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import type { LineInput } from "@handijitcom/domain-commercial-document";
import type { Row } from "@handijitcom/data";
import {
  CHARGE_KINDS,
  CUSTOMER,
  isShortConsumer,
  maxDeposit,
  moneyBackOn,
  rentalDays,
  RESERVATION,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import type { Booked } from "@handijitcom/engine-trip-fleet-and-rental";

import { isUnderRegulation, rentBasis } from "./contracts";
import type { ContractRow, Contracts } from "./contracts";
import { dayText, momentText } from "./day-text";
import { invoicedCharges, invoicedOf, invoiceLine } from "./invoicing";
import { money } from "./money";
import type { MoneySource, PayMethod } from "./money-source";
import type { TripWorld } from "./world";

const ACCRUAL = "billingschedule.accrual";

/** The kinds a consumer's deposit may be cut for (Kiralama Yön. md. 14/2). */
const FROM_DEPOSIT: ReadonlySet<string> = new Set([
  "toll",
  "toll_violation",
  "traffic_fine",
  "damage",
  "fuel",
  "extra_km",
  "late_return",
]);
/** Penalties and compensation: they stand on the account, no invoice is cut for them. */
const NOT_INVOICED: ReadonlySet<string> = new Set([
  "toll_violation",
  "traffic_fine",
  "damage",
  "value_loss",
]);

const chargeLabel = (kind: string): string =>
  CHARGE_KINDS.find(({ value }) => value === kind)?.label as string;

const refuseCash = (method: PayMethod): void => {
  if (method === "cash")
    throw tripError(
      "INVALID",
      "Tüketicinin kira ve hizmet bedeli nakit alınmaz; kart ya da havale seçin (Kiralama Yön. md. 13/1).",
      "method"
    );
};

/** A reservation's days and what its price says of them, for the rules of a cancellation. */
const bookedOf = (row: RecordServiceRow): Booked => {
  const price = JSON.parse(row["price_json"] as string) as {
    days?: number;
    rental?: number;
  };
  return {
    pickupAt: row["pickup_at"] as string,
    // Without a price list its days are still counted from its own times.
    days:
      price.days ??
      rentalDays(row["pickup_at"] as string, row["return_at"] as string, 0),
    rent: price.rental ?? 0,
  };
};

/** Whether a reservation is of a consumer's short rental; a company's card says it is not. */
const isReservationRegulated = (
  { record }: Pick<TripWorld, "record">,
  row: RecordServiceRow
): boolean => {
  const kind =
    row["customer"] === null
      ? "person"
      : record(CUSTOMER.id).get(row["customer"] as string)?.["kind"];
  return isShortConsumer({
    isConsumer: kind !== "company",
    days: bookedOf(row).days,
  });
};

/** What a receipt says of a rental: its record, the vehicle and the days. */
const forDays = (
  record: string,
  {
    vehicle,
    from,
    to,
  }: { readonly vehicle: string; readonly from: string; readonly to: string }
): string => `${record} (${vehicle}, ${momentText(from)} – ${momentText(to)})`;

/** Tells the till about the records of a rental that money is taken for. */
const registerRentalMoney = (world: TripWorld, contracts: Contracts): void => {
  const { data, hooks, services } = world;
  const { ledger } = services.party;
  const customers = () => world.record(CUSTOMER.id);

  const vehicleText = (vehicle: string): string => {
    const { plate, make, model } = world.cards.profile(
      world.cards.keysOf(vehicle).objectId
    );
    return [plate, make, model].filter(Boolean).join(" ");
  };

  // --- The reservation ---------------------------------------------------------------------------
  const reservationOf = (id: string): RecordServiceRow => {
    const row = world.record(RESERVATION.id).get(id);
    if (row === null) throw tripError("NOT_FOUND", "Rezervasyon bulunamadı.");
    return row;
  };
  /** A reservation's money needs an account: the card is opened with what it says of the renter. */
  const accountOf = (id: string): string => {
    const row = reservationOf(id);
    if (row["customer"] !== null) return row["customer"] as string;
    const known = data.db
      .prepare(
        `SELECT a.id AS id FROM party_account a JOIN party_contact c ON c.id = a.contact_id
         WHERE c.phone_e164 = ? AND c.name = ? AND a.deleted_at IS NULL AND c.deleted_at IS NULL`
      )
      .get(row["phone"] as string, row["contact_name"] as string) as
      { id: string } | undefined;
    const account =
      known?.id ??
      customers().save(
        {
          id: null,
          version: null,
          values: {
            kind: "person",
            name: row["contact_name"] as string,
            phone: row["phone"] as string,
            email: row["contact_email"] as string | null,
          },
        },
        null
      );
    contracts.linkCustomer(id, account);
    return account;
  };
  const reservation: MoneySource = {
    account: accountOf,
    reference: (id) => reservationOf(id)["code"] as string,
    subject: (id) => `${reservationOf(id)["code"] as string} rezervasyonu`,
    advanceFor: (id) => {
      const row = reservationOf(id);
      return forDays(`${row["code"] as string} numaralı rezervasyon`, {
        // The class, until a vehicle is put aside for it.
        vehicle:
          row["vehicle"] === null
            ? (row["vehicle_name"] as string)
            : vehicleText(row["vehicle"] as string),
        from: row["pickup_at"] as string,
        to: row["return_at"] as string,
      });
    },
    isAdvance: (id) => reservationOf(id)["is_open"] === true,
    checkPayment: (id, method) => {
      const row = reservationOf(id);
      if (row["status"] === "converted")
        throw tripError(
          "WRONG_STATUS",
          "Sözleşmesi yapıldı; ödemeyi kiralamanın sayfasından alın."
        );
      if (isReservationRegulated(world, row)) refuseCash(method);
    },
    debts: (id) => [{ type: TRIP_RECORD_TYPES.reservation, id }],
    invoice: (id) => ({ account: accountOf(id), lines: [] }),
  };

  // --- The contract ------------------------------------------------------------------------------
  const chargeLines = (charges: readonly Row[], code: string): LineInput[] => {
    const asked = charges.filter(
      ({ kind, status }) =>
        status === "charged" && !NOT_INVOICED.has(kind as string)
    );
    const invoiced = invoicedCharges(
      world,
      asked.map(({ id }) => id as string)
    );
    return asked.flatMap((row) => {
      const origin = {
        type: TRIP_RECORD_TYPES.chargeback,
        id: row["id"] as string,
      };
      const amount = (row["amount"] as number) + (row["fee_amount"] as number);
      return amount === 0 || invoiced.has(origin.id)
        ? []
        : [
            invoiceLine(
              [chargeLabel(row["kind"] as string), code, row["note"]]
                .filter(Boolean)
                .join(" · "),
              amount,
              origin,
              { vatRate: world.vatRate() }
            ),
          ];
    });
  };
  const rentLines = (contract: ContractRow): LineInput[] => {
    const origin = { type: TRIP_RECORD_TYPES.contract, id: contract.id };
    const invoiced = invoicedOf(world, origin);
    const left = contract.total - invoiced;
    if (contract.status === "cancelled" || left <= 0) return [];
    // Once a part is invoiced, what an extension added is one line.
    if (invoiced > 0)
      return [
        invoiceLine(`Kira farkı · ${contract.code}`, left, origin, {
          vatRate: world.vatRate(),
        }),
      ];
    const { rent, days } = rentBasis(contract);
    const line = contracts.lastLine(contract.id);
    const { plate } = world.cards.profile(
      world.cards.keysOf(line.vehicle_id).objectId
    );
    return [
      ...(rent === 0
        ? []
        : [
            invoiceLine(
              `Araç kiralama · ${plate} · ${contract.code}`,
              rent,
              origin,
              { days, vatRate: world.vatRate() }
            ),
          ]),
      ...contract.price.extras
        .filter(({ amount }) => amount > 0)
        .map(({ name, amount, vatRate }) =>
          invoiceLine(name, amount, origin, { vatRate })
        ),
    ];
  };
  const accrualLines = (id: string): LineInput[] => {
    const origin = { type: ACCRUAL, id };
    const { amount, periodStart, periodEnd, reference } =
      services.billingSchedule.getAccrual(id as never);
    return invoicedOf(world, origin) > 0
      ? []
      : [
          invoiceLine(
            `Araç kiralama · ${reference} · ${dayText(periodStart as string)}–${dayText(periodEnd as string)}`,
            amount,
            origin,
            { vatRate: world.vatRate() }
          ),
        ];
  };

  const returnedOn = (contract: ContractRow): string | null =>
    contracts.lastLine(contract.id).returned_at?.slice(0, 10) ?? null;
  const contract: MoneySource = {
    account: (id) => contracts.need(id).account_id,
    reference: (id) => contracts.need(id).code,
    subject: (id) => `${contracts.need(id).code} kiralaması`,
    advanceFor: (id) => {
      const { code, starts_at: from, ends_at: to } = contracts.need(id);
      return forDays(`${code} numaralı kiralama`, {
        vehicle: vehicleText(contracts.lastLine(id).vehicle_id),
        from,
        to,
      });
    },
    advancesOf: (id) => contracts.advancesOf(id),
    isAdvance: (id) => contracts.need(id).status === "draft",
    checkPayment: (id, method) => {
      if (isUnderRegulation(contracts.need(id))) refuseCash(method);
    },
    debts: (id) => contracts.debtsOf(contracts.need(id)),
    deposit: {
      check: (id, { kind, amount, held }) => {
        const row = contracts.need(id);
        if (row.status === "closed" || row.status === "cancelled")
          throw tripError(
            "WRONG_STATUS",
            "Kapanan kiralamaya teminat alınmaz."
          );
        if (!isUnderRegulation(row)) return;
        if (kind !== "card_hold")
          throw tripError(
            "INVALID",
            "Tüketiciden teminat yalnız kart provizyonuyla alınır (Kiralama Yön. md. 14/3).",
            "kind"
          );
        const { rent, days } = rentBasis(row);
        const most = maxDeposit(rent, days);
        if (held + amount > most)
          throw tripError(
            "INVALID",
            `Bu kiralamada teminat en çok ${money(most)} olabilir (Kiralama Yön. md. 14/1).`,
            "amount"
          );
      },
      debts: (id) => {
        const row = contracts.need(id);
        if (!isUnderRegulation(row)) return contracts.debtsOf(row);
        const kept = new Set(
          contracts
            .chargesOf(id)
            .filter(({ kind }) => !FROM_DEPOSIT.has(kind as string))
            .map(({ id: charge }) => charge as string)
        );
        return contracts.debtsOf(row).filter((debt) => !kept.has(debt.id));
      },
      checkCapture: (id, isTold) => {
        if (isUnderRegulation(contracts.need(id)) && !isTold)
          throw tripError(
            "BLOCKED",
            "Kesintiyi yapmadan önce kiracıya kalem kalem bildirin (Kiralama Yön. md. 14/2).",
            "isTold"
          );
      },
      backOn: (id) => {
        const row = contracts.need(id);
        const back = returnedOn(row);
        return back !== null && isUnderRegulation(row)
          ? moneyBackOn(back)
          : null;
      },
    },
    invoice: (id) => {
      const row = contracts.need(id);
      return {
        account: row.account_id,
        lines: [
          ...(row.kind === "short"
            ? rentLines(row)
            : contracts
                .rentDebts(row)
                .filter(({ type }) => type === ACCRUAL)
                .flatMap((ref) => accrualLines(ref.id))),
          ...chargeLines(contracts.chargesOf(id), row.code),
        ],
      };
    },
  };

  // --- A charge and a month's rent ---------------------------------------------------------------
  const chargeOf = (id: string): Row & { contract: string } =>
    data.db
      .prepare(
        `SELECT c.*, l.contract_id AS contract FROM trip_chargeback c
         JOIN trip_rental_line l ON l.id = c.line_id WHERE c.id = ?`
      )
      .get(id) as Row & { contract: string };
  const chargeback: MoneySource = {
    account: (id) => contracts.need(chargeOf(id).contract).account_id,
    reference: (id) => contracts.need(chargeOf(id).contract).code,
    subject: (id) => {
      const row = chargeOf(id);
      return `${contracts.need(row.contract).code} · ${chargeLabel(row["kind"] as string)}`;
    },
    isAdvance: () => false,
    checkPayment: (id, method) =>
      contract.checkPayment(chargeOf(id).contract, method),
    debts: (id) => [{ type: TRIP_RECORD_TYPES.chargeback, id }],
    invoice: (id) => {
      const row = chargeOf(id);
      const { account_id: account, code } = contracts.need(row.contract);
      return { account, lines: chargeLines([row], code) };
    },
  };
  const scheduleContract = (id: string): string =>
    services.billingSchedule.getAccrual(id as never).sourceId as string;
  const accrual: MoneySource = {
    // The first month's invoice is what the money before the vehicle went to.
    advancesOf: (id) => {
      const of = scheduleContract(id);
      const [first] = contracts.rentDebts(contracts.need(of));
      return first?.id === id ? contracts.advancesOf(of) : [];
    },
    account: (id) => contract.account(scheduleContract(id)),
    reference: (id) => contract.reference(scheduleContract(id)),
    subject: (id) => contract.subject(scheduleContract(id)),
    isAdvance: () => false,
    checkPayment: () => undefined,
    debts: (id) => [{ type: ACCRUAL, id }],
    invoice: (id) => ({
      account: contract.account(scheduleContract(id)),
      lines: accrualLines(id),
    }),
  };

  for (const [type, source] of [
    [TRIP_RECORD_TYPES.reservation, reservation],
    [TRIP_RECORD_TYPES.contract, contract],
    [TRIP_RECORD_TYPES.chargeback, chargeback],
    [ACCRUAL, accrual],
  ] as const)
    hooks.moneySources.set(type, source);

  hooks.advances.push((account) => [
    ...(
      data.db
        .prepare(
          `SELECT id FROM trip_reservation WHERE account_id = ?
             AND status IN ('pending','confirmed') AND deleted_at IS NULL`
        )
        .all(account) as { id: string }[]
    ).map(({ id }) => [{ type: TRIP_RECORD_TYPES.reservation, id }]),
    ...(
      data.db
        .prepare(
          `SELECT id FROM trip_rental_contract WHERE account_id = ?
             AND status IN ('draft','open') AND deleted_at IS NULL`
        )
        .all(account) as { id: string }[]
    ).map(({ id }) => contracts.moneyOf(contracts.need(id))),
  ]);

  // The oldest debt closes first: cash for the account may be cash for a consumer's rent.
  hooks.cashGuards.push((account) => {
    const isConsumers = ledger
      .openDebts({ accountId: account as AccountId })
      .some(({ movement: { sourceType, sourceId } }) => {
        const id = sourceId as string;
        if (sourceType === TRIP_RECORD_TYPES.contract)
          return isUnderRegulation(contracts.need(id));
        if (sourceType === TRIP_RECORD_TYPES.chargeback)
          return isUnderRegulation(contracts.need(chargeOf(id).contract));
        return false;
      });
    return isConsumers
      ? "Bu hesapta tüketici kiralamasının borcu var; nakit alınmaz (Kiralama Yön. md. 13/1)."
      : null;
  });
};

export { bookedOf, chargeLabel, isReservationRegulated, registerRentalMoney };
