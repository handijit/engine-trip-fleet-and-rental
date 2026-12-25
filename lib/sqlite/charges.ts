import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { Store } from "@handijitcom/data/sqlite";
import type { AccountId } from "@handijitcom/domain-party";
import type { Kurus } from "@handijitcom/decimal";
import {
  damageLimit,
  EXPERT_REPORT,
  OUTSIDE_COVER,
  tripError,
  TRIP_RECORD_TYPES,
  VALUE_LOSS_PAPER,
} from "@handijitcom/engine-trip-fleet-and-rental";

import { isUnderRegulation } from "./contracts";
import type { ContractRow, Contracts } from "./contracts";
import { money } from "./money";
import { aroundMoney } from "./payments";
import { chargeLabel } from "./rental-money";
import { TRIP_TABLE } from "./schema";
import type { TripWorld } from "./world";

type ChargeRow = {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly vehicle_id: string;
  readonly occurred_at: string;
  readonly amount: number;
  readonly fee_amount: number;
  readonly place: string;
  readonly document_no: string;
  readonly notified_on: string | null;
  readonly due_on: string | null;
  readonly line_id: string | null;
  readonly status: "charged" | "disputed" | "matched" | "unmatched" | "waived";
  readonly driver_notice_on: string | null;
  readonly driver_notice_to: string;
  readonly outside_cover: string;
  readonly note: string;
  readonly charged_on: string | null;
};

type Charges = {
  readonly store: Store;
  readonly charge: (id: string, fee?: number) => void;
  readonly contractOf: (line: string) => ContractRow;
  readonly need: (id: string) => ChargeRow;
  /** Writes a row of the return: matched to its line from the start. */
  readonly add: (row: Row) => string;
  /** Gives a claim up; its debt goes with it. */
  readonly waive: (id: string, why: string) => void;
};

/** The renters' charges: a toll, a fine, a difference of the return; each a debt of its own. */
const createCharges = (
  { clock, data, hooks, services }: TripWorld,
  contracts: Contracts
): Charges => {
  const store = createStore(data, TRIP_TABLE.chargeback);
  const { ledger } = services.party;

  const need = (id: string): ChargeRow => {
    const row = store.get(id);
    if (row === undefined)
      throw tripError("NOT_FOUND", "Kayıt bulunamadı; silinmiş olabilir.");
    return row as unknown as ChargeRow;
  };
  const contractOf = (line: string) =>
    contracts.need(contracts.lines.require(line)["contract_id"] as string);
  /** Its paper itself: one written down without its file proves nothing. */
  const hasFile = (contract: string, category: string): boolean =>
    data.db
      .prepare(
        `SELECT 1 FROM attachment_document WHERE entity_type = ? AND entity_id = ?
           AND category = ? AND file_name <> '' AND deleted_at IS NULL`
      )
      .get(TRIP_RECORD_TYPES.contract, contract, category) !== undefined;

  /** What the regulation asks of a consumer's charge; `BLOCKED` names what is missing. */
  const checkRegulated = (row: ChargeRow, line: string): void => {
    const contract = contractOf(line);
    const paper = contracts.handoverOf(line, "out");
    if (
      (row.kind === "cleaning" || row.kind === "other") &&
      row.document_no === ""
    )
      throw tripError(
        "INVALID",
        "Belgesi olmayan masraf istenmez; belge numarasını yazın (Kiralama Yön. md. 13/7).",
        "documentNo"
      );
    if (row.kind !== "damage" && row.kind !== "value_loss") return;
    if (
      paper === null ||
      paper.given_as === "" ||
      contracts.handoverOf(line, "in") === null
    )
      throw tripError(
        "BLOCKED",
        "Hasar bedeli için kiracıya verilmiş teslim belgesi ve iade belgesi gerekir (Kiralama Yön. md. 16/5, 16/6).",
        undefined,
        { reason: "papersMissing" }
      );
    if (!hasFile(contract.id, EXPERT_REPORT))
      throw tripError(
        "BLOCKED",
        "Bağımsız eksperin raporunu kiralamanın Belgeler sekmesine “Eksper raporu” türüyle ekleyin (Kiralama Yön. md. 16/5).",
        undefined,
        { reason: "expertReportMissing" }
      );
    if (row.kind === "value_loss" && !hasFile(contract.id, VALUE_LOSS_PAPER))
      throw tripError(
        "BLOCKED",
        "Değer kaybı ancak anlaşma ya da tahkim veya mahkeme kararıyla istenir; belgesini ekleyin (Kiralama Yön. md. 16/9).",
        undefined,
        { reason: "agreementMissing" }
      );
  };

  /** A damage within the cover is asked for up to the deductible, and of a consumer not at all. */
  const checkCover = (row: ChargeRow, line: string): void => {
    if (row.kind !== "damage" && row.kind !== "value_loss") return;
    const contract = contractOf(line);
    const isOutside = OUTSIDE_COVER.some(
      ({ value }) => value === row.outside_cover
    );
    const limit = damageLimit(
      {
        kind: contract.cover_kind,
        isConsumer: contract.renter_is_consumer === 1,
        deductible: contract.cover_deductible,
      },
      isOutside
    );
    const asked = contracts
      .chargesOf(contract.id)
      .filter(
        (other) =>
          other["id"] !== row.id &&
          other["status"] === "charged" &&
          other["outside_cover"] === "" &&
          (other["kind"] === "damage" || other["kind"] === "value_loss")
      )
      .reduce((sum, other) => sum + (other["amount"] as number), 0);
    if (limit !== null && asked + row.amount > limit)
      throw tripError(
        "INVALID",
        limit === 0
          ? "Güvence kapsamındaki hasar kiracıdan istenmez; güvence dışıysa nedenini seçin (Kiralama Yön. md. 16/10)."
          : `Güvence kapsamındaki hasarda en çok muafiyet kadar, ${money(limit)} istenir.`,
        "amount"
      );
  };

  const setDebt = (row: ChargeRow, amount: number): void => {
    const contract = contractOf(row.line_id as string);
    ledger.setSourceDebt({
      accountId: contract.account_id as AccountId,
      sourceType: TRIP_RECORD_TYPES.chargeback,
      sourceId: row.id,
      amount: amount as Kurus,
      date: clock.today(),
      dueOn: clock.today(),
      reference: `${contract.code} · ${chargeLabel(row.kind)}`,
      // Given up later, it stands until that day.
      reversedOn: clock.today(),
    });
  };

  /**
   * Writes a matched charge to its renter's account. A consumer pays what it is and no fee for
   * the work (Kiralama Yön. md. 13/7): a fee asked for many is written to the others alone.
   */
  const charge = (id: string, fee = 0): void => {
    const { version, status, line_id: line, amount } = need(id);
    if (line === null)
      throw tripError(
        "WRONG_STATUS",
        "Kiralamaya bağlanmayan kayıt yansıtılmaz; önce eşleştirin."
      );
    if (status !== "matched")
      throw tripError("WRONG_STATUS", "Bu kayıt zaten yansıtılmış.");
    const isRegulated = isUnderRegulation(contractOf(line));
    const added = isRegulated ? 0 : fee;
    store.update(id, version, {
      status: "charged",
      fee_amount: added,
      charged_on: clock.today(),
    });
    const row = need(id);
    if (isRegulated) checkRegulated(row, line);
    checkCover(row, line);
    setDebt(row, amount + added);
  };

  return {
    store,
    charge,
    contractOf,
    need,
    add: (row: Row): string =>
      store.insert({ status: "matched", ...row })["id"] as string,
    waive: (id: string, why: string): void => {
      const row = need(id);
      if (row.status === "waived")
        throw tripError("WRONG_STATUS", "Bu kayıttan zaten vazgeçilmiş.");
      const isAsked = row.status === "charged" || row.status === "disputed";
      aroundMoney(
        hooks,
        isAsked ? contractOf(row.line_id as string).account_id : null,
        () => {
          if (isAsked) setDebt(row, 0);
          const today = clock.today();
          const isKept = row.charged_on !== null && row.charged_on < today;
          store.update(id, row.version, {
            status: "waived",
            waive_reason: why,
            charged_on: isKept ? row.charged_on : null,
            uncharged_on: isKept ? today : null,
          });
        }
      );
    },
  };
};

export type { ChargeRow, Charges };
export { createCharges };
