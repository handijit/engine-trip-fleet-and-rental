import { createStore } from "@handijitcom/data/sqlite";
import type { AccountId, Contact, ContactId } from "@handijitcom/domain-party";
import {
  contactRecordService,
  customerStatement,
} from "@handijitcom/domain-party/sqlite";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  CUSTOMER,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { newId } from "@handijitcom/data";
import type { Kurus } from "@handijitcom/decimal";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { accept, day, id, kurus } from "../input";
import { money } from "../money";
import { cardOf, createCardFollower } from "../card-name";
import { plateSql } from "../vehicle-card";
import { TRIP_TABLE } from "../schema";
import { chargeName, statementSources } from "../statement";
import { aroundMoney } from "../payments";
import type { TripWorld } from "../world";

/** The columns `trip_customer` keeps beside a card, by the record's field. */
const TEXT_FIELDS = [
  "risk_reason",
  "id_kind",
  "id_no",
  "passport_country",
  "licence_no",
  "licence_class",
] as const;
const DATE_FIELDS = ["licence_issued_on", "licence_valid_until"] as const;

/** Who a sale was opened for, and who sold the gallery a vehicle or had one valued. */
const IS_BUYER = `EXISTS (SELECT 1 FROM trip_deal d WHERE d.buyer_account_id = a.id AND d.deleted_at IS NULL)`;
const IS_SELLER = `(EXISTS (SELECT 1 FROM trip_stock_vehicle k WHERE k.seller_account_id = a.id AND k.deleted_at IS NULL)
  OR EXISTS (SELECT 1 FROM trip_appraisal p WHERE p.account_id = a.id AND p.deleted_at IS NULL))`;
/** Whom we owe: a vehicle bought and not paid yet, a share, money ahead of the work. */
const IS_CREDITOR = `EXISTS (SELECT 1 FROM party_balance b WHERE b.account_id = a.id AND b.credit > b.debit)`;
const whether =
  (clause: string) =>
  (value: unknown): { sql: string; params: [] } => ({
    sql: value === true ? clause : `NOT ${clause}`,
    params: [],
  });

/** A customer's card as the engine's record keeps it; the record's id is the account's. */
const customerRecord = ({
  clock,
  data,
  services,
}: TripWorld): RecordService => {
  const { party } = services;
  const customers = createStore(data, TRIP_TABLE.customer);
  const follower = createCardFollower(data, services);
  const rowOf = (accountId: string, deleted = false) =>
    data.db
      .prepare(
        `SELECT id, version FROM trip_customer
         WHERE account_id = ? AND deleted_at IS ${deleted ? "NOT NULL ORDER BY deleted_at DESC LIMIT 1" : "NULL"}`
      )
      .get(accountId) as { id: string; version: number };
  // The vehicle of their last rental or purchase, read beside the page's own rows.
  const lastVehicle = data.db.prepare(
    `SELECT ${plateSql("o.code")} || ' · ' || TRIM(p.make || ' ' || p.model) AS name
     FROM (SELECT * FROM (SELECT k.starts_at AS at, v.object_id AS vehicle FROM trip_rental_contract k
             JOIN trip_vehicle v ON v.id = k.vehicle_id
             WHERE k.account_id = ?1 AND k.status <> 'cancelled' AND k.deleted_at IS NULL
             ORDER BY k.starts_at DESC LIMIT 1)
           UNION ALL
           SELECT * FROM (SELECT d.opened_on AS at, s.object_id AS vehicle FROM trip_deal d
             JOIN trip_stock_vehicle s ON s.id = d.stock_vehicle_id
             WHERE d.buyer_account_id = ?1 AND d.stage <> 'cancelled' AND d.deleted_at IS NULL
             ORDER BY d.opened_on DESC LIMIT 1))
       JOIN asset_object o ON o.id = vehicle
       JOIN vehicle_profile p ON p.object_id = vehicle AND p.deleted_at IS NULL
     ORDER BY at DESC LIMIT 1`
  );
  const record = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "account",
    // The package reads a card's kind back from what only one of them has: the account's kind
    // stays with the two it tells apart, the others are known by their kind and their role.
    kinds: {
      person: { kind: "customer", entity: "person", accountKind: "person" },
      company: { kind: "customer", entity: "company", accountKind: "company" },
      supplier: { kind: "supplier", entity: "company" },
      partner: { kind: "both", roles: ["partner"] },
      owner: { kind: "both", roles: ["owner"] },
    },
    extension: {
      from: "JOIN trip_customer s ON s.account_id = a.id AND s.deleted_at IS NULL",
      version: "s.version",
      select: [
        "s.risky AS risky",
        "s.account_id AS account_ref",
        `${IS_BUYER} AS is_buyer`,
        `${IS_SELLER} AS is_seller`,
        `${IS_CREDITOR} AS is_creditor`,
        ...TEXT_FIELDS.map((field) => `NULLIF(s.${field}, '') AS ${field}`),
        ...DATE_FIELDS.map((field) => `s.${field} AS ${field}`),
      ].join(", "),
      read: (row) => ({
        risky: row["risky"] === 1,
        is_buyer: row["is_buyer"] === 1,
        is_seller: row["is_seller"] === 1,
        is_creditor: row["is_creditor"] === 1,
        last_vehicle:
          (
            lastVehicle.get(row["account_ref"] as string) as
              { name: string } | undefined
          )?.name ?? null,
      }),
      save: ({ accountId }, { values }, previous) => {
        const patch: Record<string, unknown> = {};
        for (const field of ["risky", ...DATE_FIELDS])
          if (Object.hasOwn(values, field)) patch[field] = values[field];
        for (const field of TEXT_FIELDS)
          if (Object.hasOwn(values, field)) patch[field] = values[field] ?? "";
        if (previous === null)
          customers.insert({ account_id: accountId, ...patch });
        else {
          const row = rowOf(accountId as string);
          customers.update(row.id, row.version, patch);
        }
      },
      remove: ({ accountId }) => {
        const row = rowOf(accountId as string);
        customers.remove(row.id, row.version);
      },
      restore: ({ accountId }) => {
        const row = rowOf(accountId as string, true);
        customers.restore(row.id, row.version);
      },
      filters: {
        risky: whether("(s.risky = 1)"),
        buyer: whether(IS_BUYER),
        seller: whether(IS_SELLER),
        creditor: whether(IS_CREDITOR),
      },
    },
  });
  return {
    ...record,
    save: (save, previous) => {
      const before = save.id === null ? null : cardOf(services, save.id);
      const saved = record.save(save, previous);
      if (before !== null)
        follower.follow(
          follower.livingOf(saved),
          before,
          cardOf(services, saved)
        );
      return saved;
    },
  };
};

/** "Borç yaz": how much, since when and for what. */
const chargeInput = z.object({
  amount: kurus,
  date: day,
  description: z.string().trim().max(300).default(""),
});

/** `party`: the customers, their account, the risky ones, one customer made of two. */
const partyModule = (world: TripWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, services } = world;
  const { party } = services;
  const customers = createStore(data, TRIP_TABLE.customer);
  const follower = createCardFollower(data, services);
  const customerOps = bridge(CUSTOMER, customerRecord(world));
  const need = (customer: string): RecordServiceRow => {
    const row = world.record(CUSTOMER.id).get(customer);
    if (row === null)
      throw tripError("NOT_FOUND", "Müşteri bulunamadı; silinmiş olabilir.");
    return row;
  };
  const contactOf = (customer: string): ContactId =>
    (
      party.accounts.get(need(customer).id as AccountId) as {
        contactId: ContactId;
      }
    ).contactId;

  // --- Borç yaz ----------------------------------------------------------------------------------
  type Debt = z.infer<typeof chargeInput>;
  const debtsOf = (charge: string) =>
    party.ledger.sourceDebts({
      sourceType: TRIP_RECORD_TYPES.charge,
      sourceId: charge,
    });
  const chargeOf = (charge: string) => {
    const [debt] = debtsOf(charge);
    if (debt === undefined)
      throw tripError("NOT_FOUND", "Borç bulunamadı; silinmiş olabilir.");
    return debt.movement;
  };
  /** What stood before a change, for the screen to write again. */
  const wasOf = ({
    accountId,
    amount,
    countsFrom,
    date,
    description,
  }: ReturnType<typeof chargeOf>) => ({
    customer: accountId as string,
    amount: amount as number,
    // Corrected on a later day it is written on that day, and is of its own day still.
    date: (countsFrom ?? date) as string,
    description,
  });
  /** Asks what comes of the money collected for a debt that goes or gets smaller than it. */
  const askOfPaid = (
    {
      amount,
      openAmount,
    }: { readonly amount: number; readonly openAmount: number },
    next: number,
    yes: readonly string[]
  ): void => {
    const over = amount - openAmount - next;
    if (over > 0 && !yes.includes("collected"))
      throw tripError(
        "BLOCKED",
        `Bu borca ${money(amount - openAmount)} tahsil edilmiş. ${money(over)} müşterinin hesabında kalır; başka borcu varsa ona sayılır. Yine de ${next === 0 ? "silinsin" : "değişsin"} mi?`,
        "amount",
        { accept: "collected", over }
      );
  };
  const setCharge = (
    charge: string,
    accountId: AccountId,
    { amount, date, description }: Debt
  ): void => {
    if (date > clock.today())
      throw tripError("INVALID", "Borç ileri bir güne yazılmaz.", "date");
    aroundMoney(hooks, accountId, () => {
      party.ledger.setSourceDebt({
        accountId,
        sourceType: TRIP_RECORD_TYPES.charge,
        sourceId: charge,
        amount: amount as Kurus,
        date,
        description,
        // What was said of the days before stays: another amount is of today.
        reversedOn: clock.today(),
      });
      party.ledger.settle(accountId);
    });
  };

  return {
    ...customerOps,
    ...operationTable(operations, "party", {
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().optional(),
          exclude: id.optional(),
        }),
        run: ({ exclude, ...asked }) =>
          party.contacts
            .suggestDuplicates({
              order: "priority",
              ...(asked as { name?: string }),
              ...(exclude === undefined
                ? {}
                : { excludeId: contactOf(exclude) }),
            })
            .flatMap(({ contact, reasons }) => {
              const customer = data.db
                .prepare(
                  `SELECT s.account_id AS id FROM trip_customer s
                   JOIN party_account a ON a.id = s.account_id
                   WHERE a.contact_id = ? AND a.deleted_at IS NULL
                     AND s.deleted_at IS NULL`
                )
                .get(contact.id) as { id: string } | undefined;
              if (customer === undefined) return [];
              const row = need(customer.id);
              return [
                {
                  id: row.id,
                  version: row.version,
                  name: row["name"],
                  phone: row["phone"],
                  balance: row["balance"],
                  last_movement: row["last_movement"],
                  reasons,
                },
              ];
            }),
      }),
      "party.duplicates.merge": operation({
        input: z.object({ keep: id, merge: id, version: z.number().int() }),
        write: true,
        run: ({ keep, merge, version }) => {
          if (keep === merge)
            throw tripError("INVALID", "İki ayrı müşteri seçin.", "merge");
          const keepId = contactOf(keep);
          const mergeId = contactOf(merge);
          if (need(merge).version !== version)
            throw tripError(
              "CONFLICT",
              "Birleştirilecek müşteri bu arada değişti; sayfayı yenileyip yeniden deneyin."
            );
          const gone = party.contacts.get(mergeId) as Contact;
          const living = follower.livingOf(merge);
          party.contacts.merge({
            keepId,
            mergeId,
            mergeVersion: gone.version,
          });
          follower.follow(living, gone, cardOf(services, keep), mergeId);
          return need(keep);
        },
      }),
      /** The last card merged into this one; null when none was. */
      "party.duplicates.merged": operation({
        input: z.object({ customer: id }),
        run: ({ customer }) => party.contacts.lastMerged(contactOf(customer)),
      }),
      /** Two cards again, each with its own rows; refused once the one that stayed was worked with. */
      "party.duplicates.unmerge": operation({
        input: z.object({ merge: id }),
        write: true,
        run: ({ merge }) => {
          const { accounts, contact } = party.contacts.unmerge({
            mergeId: merge as ContactId,
          });
          for (const { fromId } of accounts) follower.takeBack(fromId, merge);
          return { name: contact.name };
        },
      }),
      "party.risk.flag": operation({
        input: z.object({
          customer: id,
          risky: z.boolean(),
          reason: z.string().trim().max(300).default(""),
        }),
        undo: "Risk işareti değişti",
        run: ({ customer, risky, reason }) => {
          if (risky && reason === "")
            throw tripError("INVALID", "Neden riskli, yazın.", "reason");
          need(customer);
          const [row] = customers.list({
            where: "account_id = ?",
            params: [customer],
          }) as unknown as [{ id: string; version: number }];
          customers.update(row.id, row.version, {
            risky,
            risk_reason: risky ? reason : "",
          });
        },
      }),
      // Borç yaz: what a customer owes, by hand. It is of no work: no invoice, no till, no turnover.
      "party.charge": operation({
        // `charge`: the one deleted just now, written again as it stood.
        input: chargeInput.extend({ customer: id, charge: id.optional() }),
        undo: "Borç yazıldı",
        run: ({ customer, charge = newId(), ...debt }) => {
          if (debtsOf(charge).length > 0)
            throw tripError("CONFLICT", "Bu borç zaten yazılı.");
          setCharge(charge, need(customer).id as AccountId, debt);
          return { charge };
        },
      }),
      /** The debt as it stands, whichever of its rows it is opened from. */
      "party.charge.get": operation({
        input: z.object({ charge: id }),
        run: ({ charge }) => wasOf(chargeOf(charge)),
      }),
      "party.charge.change": operation({
        input: chargeInput.extend({ charge: id, accept }),
        undo: "Borç değişti",
        run: ({ charge, accept: yes, ...debt }) => {
          const movement = chargeOf(charge);
          askOfPaid(movement, debt.amount, yes);
          setCharge(charge, movement.accountId, debt);
          return wasOf(movement);
        },
      }),
      "party.charge.reverse": operation({
        input: z.object({ charge: id, accept }),
        undo: "Borç silindi",
        run: ({ charge, accept: yes }) => {
          const movement = chargeOf(charge);
          const { accountId } = movement;
          askOfPaid(movement, 0, yes);
          aroundMoney(hooks, accountId, () => {
            party.ledger.removeSourceDebt({
              accountId,
              sourceType: TRIP_RECORD_TYPES.charge,
              sourceId: charge,
              reversedOn: clock.today(),
            });
            party.ledger.settle(accountId);
          });
          return wasOf(movement);
        },
      }),
      "party.account.state": operation({
        input: z.object({ customer: id }),
        run: ({ customer }) => {
          const accountId = need(customer).id as AccountId;
          const today = clock.today();
          const { balance, dueDate, overdueDays, oldestOpenDate } =
            party.ledger.accountSummary(accountId, { today });
          const debts = party.ledger
            .openDebts({ accountId, today })
            .map(({ movement, dueOn, overdue }) => ({
              movement: movement.id,
              label:
                movement.sourceType === TRIP_RECORD_TYPES.charge
                  ? chargeName(movement.description)
                  : movement.reference === ""
                    ? "Devir"
                    : movement.reference,
              date: movement.countsFrom ?? movement.date,
              open: movement.openAmount,
              dueOn,
              isOverdue: overdue,
            }));
          return {
            balance,
            overdue: debts
              .filter((debt) => debt.isOverdue)
              .reduce((sum, debt) => sum + debt.open, 0),
            dueDate,
            overdueDays,
            oldestOpenDate,
            debts,
            /** How their last payment came: money goes back the same way. */
            lastMethod:
              (
                data.db
                  .prepare(
                    `SELECT method FROM treasury_movement WHERE party_account_id = ?
                       AND kind IN ('collection', 'down_payment') AND reversed_by IS NULL AND deleted_at IS NULL
                     ORDER BY id DESC LIMIT 1`
                  )
                  .get(accountId) as { method: string | null } | undefined
              )?.method ?? null,
            /** No debt of the account forbids it: a consumer's rent is not paid in cash. */
            isCashTaken: hooks.cashGuards.every(
              (guard) => guard(customer) === null
            ),
          };
        },
      }),
      "party.account.statement": operation({
        input: z.object({
          customer: id,
          from: day.optional(),
          to: day.optional(),
        }),
        run: ({ customer, ...range }) =>
          customerStatement(
            { ledger: party.ledger, sources: statementSources(world) },
            need(customer).id as AccountId,
            range as { from?: string }
          ),
      }),
      "party.account.debtors": operation({
        input: z.object({
          search: z.string().default(""),
          overdue: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ search, overdue, offset, limit }) => {
          const page = party.ledger.debtors({
            today: clock.today(),
            search,
            overdueOnly: overdue,
            offset,
            limit,
          });
          return {
            total: page.total,
            rows: page.rows.map((row) => ({
              ...row,
              customer: row.accountId,
              phone: (
                party.contacts.get(row.contactId) as {
                  phoneE164: string | null;
                }
              ).phoneE164,
            })),
          };
        },
      }),
    }),
  };
};

export { partyModule };
