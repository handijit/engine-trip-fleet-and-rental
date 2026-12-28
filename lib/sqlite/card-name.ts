import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext, JournalEntry } from "@handijitcom/data/sqlite";
import type {
  CommercialDocument,
  PartyInput,
} from "@handijitcom/domain-commercial-document";
import type { AccountId, Contact } from "@handijitcom/domain-party";

import { TRIP_TABLE } from "./schema";
import type { TripServices } from "./services";

/** A customer's card as an invoice names its buyer. */
const buyerOf = (contact: Contact): PartyInput => ({
  ...contact,
  phone: contact.phoneE164,
});

const cardOf = (
  { party }: Pick<TripServices, "party">,
  account: string
): Contact =>
  party.contacts.get(
    (
      party.accounts.get(account as AccountId) as {
        contactId: Contact["id"];
      }
    ).contactId
  ) as Contact;

/** What still lives with a customer's card: the open reservations and the invoices' drafts. */
type Living = {
  readonly reservations: readonly string[];
  readonly drafts: readonly string[];
};

type CardFollower = {
  readonly livingOf: (account: string) => Living;
  /**
   * They take the card's change in the same step: a reservation the name and the phone, a draft
   * the buyer. Only what was the old card's own word for word: what is written otherwise by hand
   * stays. `merge` is the card that went, when they came to another by a merge.
   */
  readonly follow: (
    living: Living,
    before: Contact,
    after: Contact,
    merge?: string
  ) => void;
  /**
   * A merge taken back: what the card that came back has again says what it said before the merge,
   * but for what was written by hand since. A later name of the card that stayed stops nothing:
   * these writes are outside what the merge itself takes back.
   */
  readonly takeBack: (account: string, merge: string) => void;
};

/** The journal's note of what was written here: which changes of a row are the card's, not the user's. */
const FOLLOWED = "trip.card.followed";
const NOTE = { table: "party_account", rowId: "followed" } as const;
const ALL = Number.MAX_SAFE_INTEGER;

const said = (value: unknown): string => String(value ?? "").trim();

/** A buyer's field as the document's column, which the journal names. */
const columnOf = (field: string): string =>
  `party_${field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`;

const createCardFollower = (
  data: DataContext,
  { documents }: Pick<TripServices, "documents">
): CardFollower => {
  const { journal } = data;
  const store = createStore(data, TRIP_TABLE.reservation);

  const livingOf = (account: string): Living => ({
    reservations: store
      .list({
        where: "account_id = ? AND status IN ('pending', 'confirmed')",
        params: [account],
      })
      .map((row) => row["id"] as string),
    drafts: documents
      .list({ accountId: account, status: ["draft"], limit: ALL })
      .rows.map(({ id }) => id),
  });

  /** Writes what `next` answers for a field: another value, or the same to leave it. */
  const write = (
    { reservations, drafts }: Living,
    next: (
      row: { readonly table: string; readonly id: string },
      column: string,
      value: unknown
    ) => unknown
  ): void => {
    const { name: table } = TRIP_TABLE.reservation;
    for (const id of reservations) {
      const row = store.get(id) as Row;
      store.update(
        id,
        row["version"] as number,
        Object.fromEntries(
          ["contact_name", "phone_e164"].map((column) => [
            column,
            next({ table, id }, column, row[column]),
          ])
        ) as never
      );
    }
    for (const id of drafts) {
      // A customer's draft names its buyer from the moment it is made.
      const { party, version } = documents.get(id) as CommercialDocument & {
        readonly party: PartyInput;
      };
      const changed = (Object.keys(party) as (keyof PartyInput)[]).flatMap(
        (field) => {
          const value = next(
            { table: "commercialdocument_document", id },
            columnOf(field),
            party[field]
          );
          return said(value) === said(party[field])
            ? []
            : [[field, value] as const];
        }
      );
      if (changed.length > 0)
        documents.updateDraft(id, version, {
          party: { ...party, ...Object.fromEntries(changed) },
        });
    }
  };

  /** Notes what the work writes; a merge is noted though it wrote nothing: it is what a taking back begins at. */
  const noted = (work: () => void, merge: string | null): void => {
    const first = journal.lastSeq() + 1;
    work();
    if (merge !== null || journal.lastSeq() >= first)
      journal.event({ type: FOLLOWED, ...NOTE, data: { first, merge } });
  };

  return {
    livingOf,
    follow: (living, before, after, merge) => {
      const of = (card: Contact): ReadonlyMap<string, unknown> =>
        new Map<string, unknown>([
          ["contact_name", card.name],
          ["phone_e164", card.phoneE164],
          ...Object.entries(buyerOf(card)).map(
            ([field, value]) => [columnOf(field), value] as const
          ),
        ]);
      const [old, now] = [of(before), of(after)];
      noted(() => {
        write(living, (_, column, value) =>
          said(value) !== said(old.get(column)) ||
          // A reservation keeps the number it has when the card has none to give.
          (column === "phone_e164" && said(now.get(column)) === "")
            ? value
            : now.get(column)
        );
      }, merge ?? null);
    },
    takeBack: (account, merge) => {
      const notes = journal.read({ ...NOTE, limit: ALL });
      const start = notes.findLast(
        ({ changes }) => changes["merge"] === merge
      ) as JournalEntry;
      const first = start.changes["first"] as number;
      const spans = notes.filter(({ seq }) => seq >= start.seq);
      const isCards = ({ seq }: JournalEntry): boolean =>
        spans.some(
          (note) => seq >= (note.changes["first"] as number) && seq < note.seq
        );
      noted(() => {
        write(livingOf(account), ({ table, id }, column, value) => {
          const changes = journal
            .read({ table, rowId: id, after: first - 1, limit: ALL })
            .flatMap((entry) => {
              const change = entry.changes[column];
              return entry.op !== "event" && Array.isArray(change)
                ? [{ isCard: isCards(entry), was: change[0], is: change[1] }]
                : [];
            });
          const [earliest] = changes;
          return earliest?.isCard === true &&
            changes.some(({ isCard, is }) => isCard && said(is) === said(value))
            ? earliest.was
            : value;
        });
      }, null);
    },
  };
};

export { buyerOf, cardOf, createCardFollower };
export type { CardFollower };
