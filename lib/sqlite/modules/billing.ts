import {
  SALES_INVOICE_TYPES,
  type CommercialDocument,
} from "@handijitcom/domain-commercial-document";
import { documentRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CashSession,
  MovementId,
  MovementListRow,
} from "@handijitcom/domain-treasury";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  CUSTOMER,
  DEPOSIT,
  INVOICE,
  MOVEMENT_KINDS,
  omit,
  PAYMENT,
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { addDays } from "@handijitcom/date";
import { z } from "zod";

import { accountName, accountPhone } from "../account";
import { buyerOf, cardOf } from "../card-name";
import { HELD } from "../deposits";
import { discounted, discountInput } from "../discount";
import { accept, day, id, kurus, nothing, reason } from "../input";
import { draftInvoice, SALES_INVOICE } from "../invoicing";
import { DEPOSIT_KINDS, PAY_METHODS } from "../money-source";
import type { DepositRules, SourceRef } from "../money-source";
import { dayText } from "../day-text";
import { aroundMoney } from "../payments";
import type { Payments } from "../payments";
import type { TripWorld } from "../world";
import { closedSessions } from "../till-days";
import { TRIP_TABLE } from "../schema";

/** The days before a card's hold ends when Bugün says so. */
const HOLD_WARN_DAYS = 3;
const method = z.enum(PAY_METHODS);
const source = z.object({ type: z.string().min(1), id });
/** GİB's code of why a line has no VAT, as the company chose it. */
const exemption = z.string().trim().min(1);

/** A record's rows are its operations': no form writes them. */
const final = (message: string) => (): never => {
  throw tripError("WRONG_STATUS", message);
};

/** The money's rows as a list: the till's, the POS's and the bank's, transfers left out. */
const paymentRecord = ({
  services: { treasury },
}: TripWorld): RecordService => {
  const kinds = MOVEMENT_KINDS.map(({ value }) => value);
  const asRow = (row: MovementListRow): RecordServiceRow => ({
    id: row.id,
    version: 1,
    created_at: row.createdAt,
    updated_at: row.createdAt,
    deleted_at: null,
    number: row.number ?? "",
    date: row.date,
    customer: row.partyAccountId,
    party_name: row.partyName,
    movement_kind: row.kind,
    method: row.method,
    account_name: row.accountName,
    description: row.description,
    amount: row.amount,
    is_taken_back: row.takenBackBy !== null || row.reversedBy !== null,
  });
  const write = final(
    "Yazılan tahsilat ve ödeme değişmez; yanlışsa geri alın."
  );
  return {
    list: ({ search, filters, offset, limit }) => {
      const { from, to } = (filters["date"] ?? {}) as {
        from?: string;
        to?: string;
      };
      const page = treasury.movements({
        search,
        kinds: (filters["kind"] ?? kinds) as string[],
        from: from ?? null,
        to: to ?? null,
        partyAccountId: ((filters["customer"] as string[] | undefined)?.[0] ??
          null) as never,
        onlyStanding: true,
        offset,
        limit,
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    get: (movement) => {
      const [row] = treasury.movements({ ids: [movement as MovementId] }).rows;
      return row === undefined ? null : asRow(row);
    },
    save: write,
    remove: write,
  };
};

/** Where a deposit stands today, as SQL: a hold about to end is told apart. */
const depositStateSql = (today: string): string => `CASE
  WHEN t.status IN ('held','partly_captured') AND t.hold_expires_on <= '${addDays(today, HOLD_WARN_DAYS)}'
  THEN 'expiring' ELSE t.status END`;

const depositRecord = (world: TripWorld): RecordService => {
  const { clock, data, deposits } = world;
  const state = (): string => depositStateSql(clock.today());
  const view = tableView(data, {
    table: TRIP_TABLE.deposit,
    select:
      () => `t.account_id AS customer, ${accountName("t.account_id")} AS party_name,
      ${accountPhone("t.account_id")} AS phone, t.source_type AS source_type, t.source_id AS source_id,
      t.taken_on AS taken_on, t.kind AS deposit_kind, t.amount AS amount,
      t.captured AS captured,
      CASE WHEN t.status IN ('held','partly_captured') THEN t.amount - t.captured ELSE 0 END AS "left",
      NULLIF(t.hold_ref, '') AS hold_ref, t.hold_expires_on AS hold_expires_on,
      ${state()} AS state, t.status AS status, NULLIF(t.note, '') AS note`,
    read: (row) => ({
      reference: deposits
        .sourceOf({ type: row["source_type"] as string, id: "" })
        .reference(row["source_id"] as string),
    }),
    search:
      "(SELECT a.search FROM party_contact a JOIN party_account b ON b.contact_id = a.id WHERE b.id = t.account_id)",
    name: "t.taken_on",
    sorts: { taken_on: "t.taken_on" },
    filters: {
      state: (value) => ({
        sql: `(${state()}) IN (${(value as string[]).map(() => "?").join(",")})`,
        params: value as string[],
      }),
      customer: "t.account_id",
    },
  });
  const write = final("Teminat kendi işlemleriyle değişir.");
  return { ...view, save: write, remove: write };
};

/** `billing`: what is collected and paid, the deposits, the invoices, the till and its day end. */
const billingModule = (
  world: TripWorld,
  payments: Payments
): OperationTable => {
  const {
    bridge,
    clock,
    data,
    deposits,
    hooks,
    operations,
    outputs,
    services,
  } = world;
  const { documents, invoices, party, treasury } = services;
  const { ledger } = party;

  const { collect, needCustomer, paperOf } = payments;
  const openOf = (refs: readonly SourceRef[], account: string | null): number =>
    refs
      .flatMap(({ type, id: record }) =>
        ledger.sourceDebts({ sourceType: type, sourceId: record })
      )
      // A consigned vehicle's invoice is its owner's; the sale's debt is the buyer's.
      .filter(({ movement }) => movement.accountId === account)
      .reduce((sum, { movement }) => sum + movement.openAmount, 0);

  // --- Invoices --------------------------------------------------------------------------------
  const originsOf = (documentId: string): SourceRef[] =>
    data.db
      .prepare(
        `SELECT DISTINCT origin_type AS type, origin_id AS id FROM commercialdocument_line
         WHERE document_id = ? AND deleted_at IS NULL AND origin_id IS NOT NULL ORDER BY id`
      )
      .all(documentId) as SourceRef[];
  const invoiceRow = (document: {
    readonly id: string;
    readonly accountId: string | null;
    readonly type: string;
    readonly finalizedAt: string | null;
    readonly status: string;
    readonly eDocumentNumber: string | null;
    readonly totals: CommercialDocument["totals"];
  }) => {
    const origins = originsOf(document.id);
    const [first] = origins;
    // A cancelled invoice asks for nothing.
    const isStanding =
      document.finalizedAt !== null && document.status !== "cancelled";
    return {
      customer: document.accountId,
      reference:
        first === undefined
          ? null
          : deposits.sourceOf(first).reference(first.id),
      open_amount:
        document.type === SALES_INVOICE && isStanding
          ? Math.min(
              openOf(origins, document.accountId),
              document.totals.payable
            )
          : null,
      lacks_e_document: isStanding && document.eDocumentNumber === null,
    };
  };
  // Without a restore: a removed draft is prepared again from its record, which may have another
  // invoice by then.
  const invoiceRecord = omit(
    documentRecordService(documents, {
      types: [...SALES_INVOICE_TYPES],
      row: invoiceRow,
      filters: {
        "no-e-document": {
          query: (value) => ({ lacksEDocument: value === true }),
        },
      },
    }),
    "restore"
  );
  const needInvoice = (documentId: string): CommercialDocument => {
    const document = documents.get(documentId);
    if (
      document === null ||
      !(SALES_INVOICE_TYPES as readonly string[]).includes(document.type)
    )
      throw tripError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };

  // --- Money -----------------------------------------------------------------------------------
  const paymentView = (row: MovementListRow) => ({
    id: row.id,
    number: row.number,
    kind: row.kind,
    method: row.method,
    amount: row.amount,
    currency: row.currency,
    date: row.date,
    partyName: row.partyName,
    description: row.description,
    accountName: row.accountName,
    undo: isOwnStep(row) ? null : row.undo,
    isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
  });
  /** A deposit's money and an expense's go back with their own record. */
  const isOwnStep = (row: Pick<MovementListRow, "kind" | "sourceType">) =>
    row.kind.startsWith("deposit") ||
    row.sourceType === TRIP_RECORD_TYPES.deposit ||
    row.sourceType === TRIP_RECORD_TYPES.vehicleExpense;

  // --- The day end -----------------------------------------------------------------------------
  /**
   * What the POS took since the till was last counted: a day left open overnight is counted with
   * its evening, one opened again without what was counted already. CROSS JOIN: from the POS to its own
   * movements; a till never counted would have every movement of the years read by its day.
   */
  const cardSince = (till: string): number =>
    (
      data.db
        .prepare(
          `WITH counted AS (SELECT COALESCE(MAX(closed_at), '') AS at,
              COALESCE(MAX(closing_date), '') AS day
             FROM treasury_session WHERE account_id = ? AND deleted_at IS NULL)
           SELECT COALESCE(SUM(m.amount), 0) AS total
           FROM counted c CROSS JOIN treasury_account a ON a.kind = 'pos'
           CROSS JOIN treasury_movement m ON m.account_id = a.id
             AND m.date >= c.day AND m.created_at > c.at`
        )
        .get(till) as { total: number }
    ).total;
  const readSession = () => {
    const till = treasury.accountFor({ method: "cash" });
    const card = cardSince(till.id);
    // Asking for the till opened its day.
    const { id: sessionId } = treasury.currentSession(till.id) as CashSession;
    return {
      tills: [
        {
          accountId: till.id,
          summary: treasury.sessionSummary(sessionId),
          comparisons: card === 0 ? [] : [{ label: "Kart", expected: card }],
          lines: [],
        },
      ],
      blockers: [],
    };
  };

  hooks.today.push(() => ({
    figures: {
      deposits: (
        data.db
          .prepare(
            `SELECT COUNT(*) AS count FROM trip_deposit
           WHERE status IN ('held','partly_captured') AND deleted_at IS NULL`
          )
          .get() as { count: number }
      ).count,
    },
  }));
  hooks.today.push((today) => ({
    items: (
      data.db
        .prepare(
          `SELECT t.id AS id, t.source_type AS type, t.source_id AS source, t.hold_expires_on AS ends,
             t.amount - t.captured AS amount,
             ${accountName("t.account_id")} AS name
           FROM trip_deposit t WHERE t.deleted_at IS NULL AND t.status IN (${HELD.map(() => "?").join(",")})
           ORDER BY t.created_at`
        )
        .all(...HELD) as {
        id: string;
        type: string;
        source: string;
        ends: string | null;
        amount: number;
        name: string;
      }[]
    ).flatMap(({ id: deposit, type, source: record, ends, name, amount }) => {
      const from = deposits.sourceOf({ type, id: record });
      const back = (from.deposit as DepositRules).backOn(record);
      const isEnding = ends !== null && ends <= addDays(today, HOLD_WARN_DAYS);
      if (back === null && !isEnding) return [];
      return [
        {
          group: "deposits",
          id: deposit,
          record,
          title: `${name} · ${from.reference(record)}`,
          text:
            back === null
              ? `Kart provizyonu ${ends === today ? "bugün" : dayText(ends as string)} bitiyor`
              : back < today
                ? `Teminatın iade süresi geçti (${dayText(back)})`
                : `Teminat en geç ${dayText(back)} iade edilir`,
          amount,
          // The day that comes first: the deposit's own, or the card hold's.
          due: [back, ends].filter((day) => day !== null).sort()[0] as string,
        },
      ];
    }),
  }));

  return {
    ...bridge(PAYMENT, paymentRecord(world)),
    ...bridge(DEPOSIT, depositRecord(world)),
    ...bridge(INVOICE, invoiceRecord as unknown as RecordService),
    ...operationTable(operations, "billing", {
      // What a discount being typed comes to, before it is saved.
      "billing.discounted": operation({
        input: z.object({
          total: z.number().int().min(0),
          discount: discountInput,
        }),
        run: ({ total, discount }) => {
          const { net, columns } = discounted(total, discount, true);
          return { net, amount: columns.discount_amount };
        },
      }),
      "billing.collect": operation({
        input: z.object({
          customer: id.nullable().default(null),
          source: source.nullable().default(null),
          amount: kurus,
          method,
          accept,
        }),
        write: true,
        run: ({ customer, source: ref, amount, method: how, accept: yes }) =>
          paperOf(collect({ customer, amount, how, ref, accept: yes })),
      }),
      // What we owe: a supplier, a seller, a partner, a customer's money that goes back.
      "billing.pay": operation({
        input: z.object({
          customer: id,
          amount: kurus,
          method: z.enum(["cash", "wire_transfer"]),
          note: z.string().trim().max(200).default(""),
          accept,
        }),
        write: true,
        run: ({ customer, amount, method: how, note, accept: yes }) => {
          needCustomer(customer);
          return paperOf(
            payments.pay({ customer, amount, how, note, accept: yes })
          );
        },
      }),
      "billing.payment.detail": operation({
        input: z.object({ movement: id }),
        run: ({ movement }) => {
          const [row] = treasury.movements({
            ids: [movement as MovementId],
          }).rows;
          if (row === undefined)
            throw tripError("NOT_FOUND", "Tahsilat bulunamadı.");
          return paymentView(row);
        },
      }),
      "billing.collect.reverse": operation({
        input: z.object({ movement: id, reason }),
        write: true,
        run: ({ movement: movementId, reason: why }) => {
          const movement = treasury.getMovement(movementId as MovementId);
          if (isOwnStep(movement))
            throw tripError(
              "WRONG_STATUS",
              "Teminat ve masraf kendi kaydından geri alınır."
            );
          const back = aroundMoney(hooks, movement.partyAccountId, () =>
            treasury.takeBack(movement.id, { reason: why })
          );
          // Money of a closed day goes back with a receipt of its own.
          for (const row of back)
            if (row.number !== null)
              outputs.render({ output: "payment", record: row.id });
          return { movements: back.map((row) => row.id) };
        },
      }),

      "billing.deposit.take": operation({
        input: z.object({
          source,
          kind: z.enum(DEPOSIT_KINDS),
          amount: kurus,
          holdRef: z.string().trim().max(60).default(""),
          holdExpiresOn: day.nullable().default(null),
          note: z.string().trim().max(300).default(""),
        }),
        write: true,
        run: ({ source: ref, ...taken }) => {
          const deposit = deposits.take({ source: ref, ...taken });
          const { treasury_deposit_id: money } = deposits.need(deposit);
          if (money === null) return { deposit, paper: null };
          const [event] = treasury.getDeposit(money as never).events;
          return {
            deposit,
            paper: paperOf((event as { movementId: string }).movementId),
          };
        },
      }),
      // What the dialog of a cut offers: what is left and what is owed for the record.
      "billing.deposit.detail": operation({
        input: z.object({ deposit: id }),
        run: ({ deposit }) => {
          const row = deposits.need(deposit);
          return {
            left: HELD.includes(row.status) ? row.amount - row.captured : 0,
            owed: deposits.owed(deposits.refOf(row)),
          };
        },
      }),
      "billing.deposit.capture": operation({
        input: z.object({
          deposit: id,
          amount: kurus,
          reason,
          isTold: z.boolean().default(false),
        }),
        write: true,
        run: ({ deposit, amount, reason: why, isTold }) => {
          const { movement } = deposits.capture(deposit, amount, why, isTold);
          return { paper: movement === null ? null : paperOf(movement) };
        },
      }),
      "billing.deposit.release": operation({
        input: z.object({ deposit: id }),
        write: true,
        run: ({ deposit }) => {
          if (deposits.need(deposit).kind !== "card_hold")
            throw tripError(
              "WRONG_STATUS",
              "Nakit ve havale teminat iade edilir; serbest bırakma kart provizyonu içindir."
            );
          deposits.giveBack(deposit, null);
        },
      }),
      "billing.deposit.refund": operation({
        input: z.object({
          deposit: id,
          method: z.enum(["cash", "wire_transfer"]).nullable().default(null),
          accept,
        }),
        write: true,
        run: ({ deposit, method: how, accept: yes }) => {
          if (deposits.need(deposit).kind === "card_hold")
            throw tripError(
              "WRONG_STATUS",
              "Kart provizyonu iade edilmez, serbest bırakılır."
            );
          return {
            paper: paperOf(
              deposits.giveBack(deposit, how, yes).movement as string
            ),
          };
        },
      }),
      "billing.deposit.reverse": operation({
        input: z.object({ deposit: id, reason }),
        write: true,
        run: ({ deposit, reason: why }) => {
          deposits.undoLast(deposit, why);
        },
      }),

      "billing.invoice.draft": operation({
        input: z.object({ source }),
        undo: "Fatura taslağı hazırlandı",
        run: ({ source: ref }) => {
          const drafted = draftInvoice(world, ref);
          if (drafted === null)
            throw tripError(
              "CONFLICT",
              "Faturalanacak kalem yok; faturası zaten var."
            );
          return drafted;
        },
      }),
      "billing.invoice.return": operation({
        input: z.object({
          invoice: id,
          lines: z
            .array(z.object({ line: id, quantity: z.number().int().min(1) }))
            .min(1)
            .optional(),
        }),
        undo: "İade faturası taslağı hazırlandı",
        run: ({ invoice, lines }) => {
          const { finalizedAt, type } = needInvoice(invoice);
          if (type !== SALES_INVOICE || finalizedAt === null)
            throw tripError(
              "WRONG_STATUS",
              "İade faturası yalnız kesilmiş satış faturasından hazırlanır."
            );
          const document = invoices.returnDraft(invoice, {
            date: clock.today(),
            ...(lines === undefined ? {} : { lines: lines as never }),
          });
          // It copies the buyer of the issued one; a draft is made out to the card as it is now.
          const draft = documents.updateDraft(document.id, document.version, {
            party: buyerOf(cardOf(services, document.accountId as string)),
          });
          return { id: draft.id, version: draft.version };
        },
      }),
      // Why lines of a draft have no VAT: of all that lack a reason, or of the ones named.
      "billing.invoice.exemption": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          exemption,
          lines: z.array(id).min(1).optional(),
        }),
        undo: "KDV istisna kodu seçildi",
        run: ({ invoice, version, exemption: code, lines }) => {
          needInvoice(invoice);
          const draft = invoices.exempt(invoice, version, code, lines);
          return { id: draft.id, version: draft.version };
        },
      }),
      "billing.invoice.issue": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          exemption: exemption.nullable().default(null),
        }),
        write: true,
        run: ({ invoice, version, exemption: code }) => {
          needInvoice(invoice);
          const issued = invoices.issue(invoice, version, { exemption: code });
          outputs.render({ output: "invoice", record: issued.id });
          return {
            id: issued.id,
            number: issued.number,
          };
        },
      }),
      // The invoice alone is taken back (its number is never given again): the record, its debt and
      // the money taken for it stay as they are, and it can be invoiced again.
      "billing.invoice.cancel": operation({
        input: z.object({ invoice: id }),
        write: true,
        run: ({ invoice }) => {
          const { finalizedAt, type } = needInvoice(invoice);
          if (type !== SALES_INVOICE || finalizedAt === null)
            throw tripError(
              "WRONG_STATUS",
              "Yalnız kesilmiş satış faturası iptal edilir."
            );
          const { number } = documents.cancel(invoice, {
            reason: "Yanlış kesildi",
            // Never before the invoice: a draft is of its day, and the file's clock never goes back.
            date: clock.today(),
          });
          return { id: invoice, number };
        },
      }),
      // Who the draft is made out to; the debt stays with whom the record is of.
      "billing.invoice.recipient": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          customer: id,
        }),
        undo: "Faturanın alıcısı değişti",
        run: ({ invoice, version, customer }) => {
          const { finalizedAt, type } = needInvoice(invoice);
          if (type !== SALES_INVOICE || finalizedAt !== null)
            throw tripError(
              "WRONG_STATUS",
              "Alıcı yalnız fatura taslağında değişir."
            );
          needCustomer(customer);
          const draft = documents.updateDraft(invoice, version, {
            accountId: customer,
          });
          return { id: draft.id, version: draft.version };
        },
      }),
      "billing.invoice.detail": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => {
          const document = needInvoice(invoice);
          return {
            document,
            ...invoiceRow(document),
            origins: originsOf(invoice),
            related: invoices.related(invoice),
            /** Said on the draft: the invoice itself is sent from elsewhere. */
            isEInvoicePayer:
              world.program.isModuleOn("rental") &&
              document.accountId !== null &&
              world.record(CUSTOMER.id).get(document.accountId)?.[
                "e_invoice"
              ] === true,
          };
        },
      }),
      "billing.invoice.eInvoice.check": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => invoices.check(invoice),
      }),
      "billing.invoice.eInvoice": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => invoices.file(invoice),
      }),
      "billing.invoice.eArchive.portal": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => invoices.portal(invoice),
      }),
      "billing.invoice.eDocument": operation({
        input: z.object({
          invoice: id,
          number: z.string().trim().max(40),
          uuid: z.string().trim().max(40),
        }),
        write: true,
        run: ({ invoice, number, uuid }) => {
          invoices.recordEDocument(invoice, {
            number: number === "" ? null : number,
            uuid: uuid === "" ? null : uuid,
          } as never);
        },
      }),

      "treasury.session.read": operation({
        input: nothing,
        write: true,
        run: readSession,
      }),
      "treasury.session.close": operation({
        input: z.object({
          counts: z
            .array(
              z.object({
                sessionId: id,
                counted: z.number().int().min(0),
                comparisons: z
                  .array(
                    z.object({
                      label: z.string(),
                      expected: z.number().int(),
                      reported: z.number().int(),
                    })
                  )
                  .default([]),
                note: z.string().nullable().default(null),
                accept,
              })
            )
            .min(1),
        }),
        write: true,
        run: ({ counts }) => {
          const closed = treasury.closeSessions(
            counts.map((count) => ({ ...count, date: clock.today() })) as never
          );
          for (const session of closed)
            outputs.render({ output: "cash-close", record: session.id });
          return closed.map(({ id: sessionId, difference }) => ({
            id: sessionId,
            difference,
          }));
        },
      }),
      "treasury.session.list": operation({
        input: z.object({
          /** Any part of the closing day, as the screens write it. */
          search: z.string().trim().default(""),
          /** Only the days counted. */
          closed: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: ({ search, closed, ...page }) =>
          search === "" && !closed
            ? treasury.listSessions(page)
            : closedSessions(treasury, search, page),
      }),
    }),
  };
};

export { billingModule, depositStateSql };
