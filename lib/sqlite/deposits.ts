import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId, MovementId } from "@handijitcom/domain-party";
import type { DepositId } from "@handijitcom/domain-treasury";
import {
  tripError,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { accountName } from "./account";
import type {
  DepositKind,
  DepositRules,
  MoneySource,
  SourceRef,
} from "./money-source";
import { aroundMoney } from "./payments";
import { TRIP_TABLE } from "./schema";
import type { TripWorld } from "./world";

/** The deposit's own row. */
type DepositRow = {
  readonly id: string;
  readonly version: number;
  readonly source_type: string;
  readonly source_id: string;
  readonly account_id: string;
  readonly kind: DepositKind;
  readonly amount: number;
  readonly captured: number;
  readonly status: string;
  readonly treasury_deposit_id: string | null;
};

type TakeDeposit = {
  readonly source: SourceRef;
  readonly kind: DepositKind;
  readonly amount: number;
  readonly holdRef: string;
  readonly holdExpiresOn: string | null;
  readonly note: string;
};

type Deposits = {
  readonly need: (id: string) => DepositRow;
  readonly ofSource: (ref: SourceRef) => DepositRow[];
  readonly refOf: (row: DepositRow) => SourceRef;
  readonly sourceOf: (ref: SourceRef) => MoneySource;
  /** What a record still holds, for its page, its papers and its closing. */
  readonly heldOf: (ref: SourceRef) => number;
  /** Whose money is held for a record. */
  readonly holdersOf: (ref: SourceRef) => readonly string[];
  /** What a deposit may be cut for now. */
  readonly owed: (ref: SourceRef) => number;
  readonly take: (deposit: TakeDeposit) => string;
  readonly capture: (
    id: string,
    amount: number,
    why: string,
    isTold: boolean
  ) => { readonly movement: string | null };
  /** Gives back what is left: the hold let go at the POS, or the money itself. */
  readonly giveBack: (
    id: string,
    method: "cash" | "wire_transfer" | null,
    accept?: readonly string[]
  ) => { readonly movement: string | null };
  /** Takes the last step back: a return, a cut, or the taking itself. */
  readonly undoLast: (id: string, why: string) => void;
};

const HELD = ["held", "partly_captured"];
const ACCOUNT_METHOD = { cash: "cash", transfer: "wire_transfer" } as const;

/**
 * The deposits (engine document section 3.5): not a payment of any debt until a part is cut. Cash
 * and a transfer stand in the till and the bank as `treasury_deposit`, off the customer's account;
 * a card's hold moves no money and stands in `trip_deposit` alone. A cut is a collection that
 * closes the debts of the deposit's own record.
 */
const createDeposits = ({
  clock,
  data,
  hooks,
  services,
}: Pick<TripWorld, "clock" | "data" | "hooks" | "services">): Deposits => {
  const { party, treasury } = services;
  const { ledger } = party;
  const store = createStore(data, TRIP_TABLE.deposit);

  const sourceOf = ({ type }: SourceRef): MoneySource => {
    const source = hooks.moneySources.get(type);
    if (source === undefined)
      throw tripError("INVALID", "Bu kayıt için para alınmaz.");
    return source;
  };
  const need = (id: string): DepositRow => {
    const row = store.get(id);
    if (row === undefined) throw tripError("NOT_FOUND", "Teminat bulunamadı.");
    return row as unknown as DepositRow;
  };
  const needHeld = (id: string): DepositRow => {
    const row = need(id);
    if (!HELD.includes(row.status))
      throw tripError("WRONG_STATUS", "Bu teminat zaten kapanmış.");
    return row;
  };
  const ofSource = ({ type, id }: SourceRef): DepositRow[] =>
    store.list({
      where: "source_type = ? AND source_id = ?",
      params: [type, id],
      orderBy: "created_at, id",
    }) as unknown as DepositRow[];
  const refOf = (row: DepositRow): SourceRef => ({
    type: row.source_type,
    id: row.source_id,
  });
  const change = (row: DepositRow, patch: Row): void => {
    store.update(row.id, row.version, patch);
  };
  /** The open debts of a deposit's record, the first first. */
  const openDebts = (ref: SourceRef) =>
    (sourceOf(ref).deposit as DepositRules)
      .debts(ref.id)
      .flatMap(({ type, id }) =>
        ledger.sourceDebts({ sourceType: type, sourceId: id })
      )
      .filter(({ movement }) => movement.openAmount > 0)
      .map(({ movement }) => ({ id: movement.id, open: movement.openAmount }));
  const owed = (ref: SourceRef): number =>
    openDebts(ref).reduce((sum, debt) => sum + debt.open, 0);

  const take = ({ source: ref, kind, ...taken }: TakeDeposit): string => {
    const source = sourceOf(ref);
    const { deposit: rules } = source;
    if (rules === undefined)
      throw tripError("INVALID", "Bu kayıt için teminat alınmaz.");
    if (kind === "card_hold" && taken.holdRef === "")
      throw tripError(
        "INVALID",
        "POS'un verdiği provizyon numarasını yazın.",
        "holdRef"
      );
    if (taken.holdExpiresOn !== null && taken.holdExpiresOn < clock.today())
      throw tripError(
        "INVALID",
        "Provizyon bitişi bugünden önce olamaz.",
        "holdExpiresOn"
      );
    rules.check(ref.id, {
      kind,
      amount: taken.amount,
      held: ofSource(ref)
        .filter(({ status }) => HELD.includes(status))
        .reduce((sum, row) => sum + row.amount - row.captured, 0),
    });
    const accountId = source.account(ref.id);
    const partyName = (
      data.db.prepare(`SELECT ${accountName("?")} AS name`).get(accountId) as {
        name: string;
      }
    ).name;
    const money =
      kind === "card_hold"
        ? null
        : treasury.receiveDeposit({
            kind: "deposit",
            accountId: treasury.accountFor({ method: ACCOUNT_METHOD[kind] }).id,
            amount: taken.amount as Kurus,
            date: clock.today(),
            method: ACCOUNT_METHOD[kind],
            partyName,
            sourceType: ref.type,
            sourceId: ref.id,
            note: `Teminat · ${source.subject(ref.id)}`,
          });
    return store.insert({
      source_type: ref.type,
      source_id: ref.id,
      account_id: accountId,
      kind,
      amount: taken.amount,
      status: "held",
      taken_on: clock.today(),
      treasury_deposit_id: money?.deposit.id ?? null,
      hold_ref: kind === "card_hold" ? taken.holdRef : "",
      hold_expires_on: kind === "card_hold" ? taken.holdExpiresOn : null,
      note: taken.note,
    })["id"] as string;
  };

  const capture = (
    id: string,
    amount: number,
    why: string,
    isTold: boolean
  ): { movement: string | null } => {
    const row = needHeld(id);
    const ref = refOf(row);
    const source = sourceOf(ref);
    (source.deposit as DepositRules).checkCapture(ref.id, isTold);
    if (amount > row.amount - row.captured)
      throw tripError("INVALID", "Kesinti kalan teminatı aşıyor.", "amount");
    const debts = openDebts(ref);
    if (amount > debts.reduce((sum, debt) => sum + debt.open, 0))
      throw tripError(
        "INVALID",
        "Kesinti, bu kaydın ödenmemiş borcunu aşıyor.",
        "amount"
      );
    const reference = `Teminattan kesinti ${source.reference(ref.id)}`;
    const accountId = row.account_id as AccountId;
    let credit: MovementId;
    let movement: string | null = null;
    if (row.treasury_deposit_id === null) {
      const cash = treasury.recordMovement({
        kind: "collection",
        accountId: treasury.accountFor({ method: "card" }).id,
        amount: amount as Kurus,
        date: clock.today(),
        method: "card",
        partyAccountId: accountId as never,
        documentRef: source.reference(ref.id),
        description: `${reference}: ${why}`,
        sourceType: TRIP_RECORD_TYPES.deposit,
        sourceId: id,
      });
      movement = cash.id;
      credit = cash.partyMovementId as unknown as MovementId;
    } else {
      const { events } = treasury.offsetDeposit(
        row.treasury_deposit_id as DepositId,
        {
          date: clock.today(),
          amount: amount as Kurus,
          reference: source.reference(ref.id),
          note: why,
        }
      );
      credit = ledger.post({
        accountId,
        date: clock.today(),
        kind: "collection",
        side: "credit",
        amount: amount as Kurus,
        sourceType: TRIP_RECORD_TYPES.depositCapture,
        sourceId: (events.at(-1) as { id: string }).id,
        reference,
        description: why,
      }).id;
    }
    // The cut pays what it was cut for, not an older debt of another record.
    let left = amount;
    for (const debt of debts) {
      if (left === 0) break;
      const part = Math.min(left, debt.open);
      ledger.allocate(debt.id, credit, part as Kurus);
      left -= part;
    }
    const captured = row.captured + amount;
    const isWhole = captured === row.amount;
    change(row, {
      captured,
      status: isWhole ? "captured" : "partly_captured",
      closed_at: isWhole ? clock.now() : null,
    });
    return { movement };
  };

  const giveBack = (
    id: string,
    method: "cash" | "wire_transfer" | null,
    accept: readonly string[]
  ): { movement: string | null } => {
    const row = needHeld(id);
    let movement: string | null = null;
    if (row.treasury_deposit_id !== null) {
      const { events } = treasury.refundDeposit(
        row.treasury_deposit_id as DepositId,
        {
          date: clock.today(),
          accept,
          ...(method === null
            ? {}
            : { method, accountId: treasury.accountFor({ method }).id }),
        }
      );
      movement = (events.at(-1) as { movementId: string }).movementId;
    }
    change(row, {
      status: row.treasury_deposit_id === null ? "released" : "refunded",
      closed_at: clock.now(),
    });
    return { movement };
  };

  const undoLast = (id: string, why: string): void => {
    const row = need(id);
    const statusOf = (captured: number): Row => ({
      captured,
      status: captured === 0 ? "held" : "partly_captured",
      closed_at: null,
    });
    if (row.treasury_deposit_id === null) {
      if (row.status === "released") {
        change(row, statusOf(row.captured));
        return;
      }
      const [cut] = treasury
        .movements({
          sourceType: TRIP_RECORD_TYPES.deposit,
          sourceId: id,
          kinds: ["collection"],
        })
        .rows.filter(({ undo }) => undo !== null);
      if (cut === undefined) {
        store.remove(id, row.version);
        return;
      }
      treasury.takeBack(cut.id, { reason: why });
      change(row, statusOf(row.captured - cut.amount));
      return;
    }
    const { events } = treasury.getDeposit(
      row.treasury_deposit_id as DepositId
    );
    const undone = new Set(events.map(({ reverses }) => reverses));
    const last = events
      .filter(
        ({ id: event, reverses }) => reverses === null && !undone.has(event)
      )
      .at(-1) as (typeof events)[number];
    treasury.reverseDepositEvent(last.id, { reason: why });
    if (last.kind === "received") {
      store.remove(id, row.version);
      return;
    }
    if (last.kind === "offset") {
      const credit = ledger.findBySource(
        TRIP_RECORD_TYPES.depositCapture,
        last.id
      ) as { id: MovementId };
      // Today, as the money's own row: the days before keep what they were told by.
      ledger.reverse(credit.id, { reason: why, date: clock.today() });
    }
    change(
      row,
      statusOf(row.captured - (last.kind === "offset" ? last.amount : 0))
    );
  };

  /** A deposit's step moves its customer's money: a rental that waited for it ends. */
  const follow = <Result>(id: string, move: () => Result): Result =>
    aroundMoney(hooks, need(id).account_id, move);

  return {
    capture: (id, ...cut) => follow(id, () => capture(id, ...cut)),
    giveBack: (id, method, accept = []) =>
      follow(id, () => giveBack(id, method, accept)),
    need,
    ofSource,
    owed,
    refOf,
    sourceOf,
    take,
    undoLast: (id, why) => {
      follow(id, () => {
        undoLast(id, why);
      });
    },
    holdersOf: (ref) =>
      ofSource(ref)
        .filter(({ status }) => HELD.includes(status))
        .map(({ account_id: account }) => account),
    heldOf: (ref: SourceRef): number =>
      ofSource(ref)
        .filter(({ status }) => HELD.includes(status))
        .reduce((sum, row) => sum + row.amount - row.captured, 0),
  };
};

export type { DepositRow, Deposits };
export { createDeposits, HELD };
