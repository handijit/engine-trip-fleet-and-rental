import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { TripWorld } from "@handijitcom/engine-trip-fleet-and-rental/sqlite";
import { createTestWorld } from "@handijitcom/engine-trip-fleet-and-rental/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  createCardMove,
  moveReferences,
  referencesTo,
} from "../../lib/sqlite/merge";

/** The open file's services. */
const open = (): TripWorld => {
  let engine: TripWorld | undefined;
  const world = createTestWorld({
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  onTestFinished(world.close);
  return engine as TripWorld;
};

describe("a merge of two cards", () => {
  // Every table of the chain: a package without its face in `party.ts`, or a new column that
  // names a card, fails here. A column that never names one is exempt, with the reason (ORTAK
  // section 17).
  it("moves every column that names a card", () => {
    const { data, party } = open();
    expect(auditPartyMerge({ data, party, exempt: {} }).problems).toEqual([]);
  });

  it("calls the ledgers for an account, and every package for both", () => {
    const calls: string[] = [];
    const move = createCardMove(() => ({
      subjects: [
        {
          moveSubject: (type, from, to) => calls.push(`${type} ${from}>${to}`),
        },
      ],
      accounts: [
        { movePartyAccount: (from, to) => calls.push(`${from}>${to}`) },
      ],
    }));
    move("party.contact", "a", "b");
    move("party.account", "c", "d");
    expect(calls).toEqual(["party.contact a>b", "c>d", "party.account c>d"]);
  });

  it("moves the engine's own rows, each in the journal", () => {
    const { data, party } = open();
    const [from, to] = ["Veli C.", "Veli Can"].map(
      (name) => party.contacts.save({ kind: "customer", name }).id
    ) as [string, string];
    data.db.exec(
      "CREATE TABLE trip_visit (id TEXT PRIMARY KEY, contact_id TEXT, note TEXT)"
    );
    data.db.prepare("INSERT INTO trip_visit VALUES ('1', ?, '')").run(from);
    const references = referencesTo(
      [
        {
          name: "trip_visit",
          columns: {
            contact_id: { type: "id", references: "party_contact" },
            note: { type: "text" },
          },
        } as never,
      ],
      "party_contact"
    );
    expect(references).toEqual([{ table: "trip_visit", column: "contact_id" }]);
    moveReferences(data, references, from, to);
    expect(findPartyReferences(data.db, to)).toContain("trip_visit.contact_id");
    expect(data.journal.verify().ok).toBe(true);
  });
});
