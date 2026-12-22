import { addDays } from "@handijitcom/date";
import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

import type { SampleFile } from "./sample-files";

/** What the engine's sample scripts are told besides. */
type TripSampleExtra = {
  /**
   * Does something without asking for the files a sale needs or the company's facts a contract
   * is printed with: the sample is loaded before they are written, and never makes them up.
   */
  readonly withoutPapers: (work: () => void) => void;
  /** Puts a file beside a record: a page, or the picture of a car. */
  readonly attach: (file: SampleFile) => void;
};
type TripSampleScript = SampleScript<TripSampleExtra>;
type Call = Parameters<TripSampleScript>[0];
type Context = Parameters<TripSampleScript>[1];
type Values = Readonly<Record<string, unknown>>;
type SampleRow = { readonly id: string; readonly version: number } & Values;

/** Kuruş of a lira amount. */
const lira = (amount: number): number => Math.round(amount * 100);

/** A T.C. number that passes its check, out of nine digits. */
const nationalId = (nine: number): string => {
  const digits = Array.from(String(nine), Number);
  const sum = (from: number): number =>
    digits.reduce(
      (total, digit, index) => (index % 2 === from ? total + digit : total),
      0
    );
  const tenth = (((sum(0) * 7 - sum(1)) % 10) + 10) % 10;
  const eleventh = (sum(0) + sum(1) + tenth) % 10;
  return `${String(nine)}${String(tenth)}${String(eleventh)}`;
};

type SampleTools = {
  call: Call;
  day: (offset: number) => string;
  add: (channel: string, values: Values) => SampleRow;
  /** Remembers what is done that many days from today, at a time of that day. */
  plan: (offset: number, time: string, work: () => void) => void;
  /** Does what was remembered, the oldest first: the numbers go by the days. */
  run: () => void;
};

/** The ways a sample is written: through the operations, each at its own day of the past. */
const sampleTools = (call: Call, { on, today }: Context): SampleTools => {
  const steps: { day: number; time: string; work: () => void }[] = [];
  return {
    call,
    day: (offset) => addDays(today, offset),
    add: (channel, values) =>
      call<{ row: SampleRow }>(`${channel}:save`, values).row,
    plan: (offset, time, work) => {
      steps.push({ day: offset, time, work });
    },
    run: () => {
      const inOrder = steps.toSorted(
        (left, right) =>
          left.day - right.day || left.time.localeCompare(right.time)
      );
      for (const { day, time, work } of inOrder)
        on(addDays(today, day), work, time);
    },
  };
};

/** Cuts the invoices whose drafts a rental or a sale left. */
const issueInvoices = (
  { call }: SampleTools,
  invoices: readonly { readonly id: string }[]
): void => {
  for (const { id } of invoices) {
    const { document } = call<{ document: SampleRow }>(
      "billing.invoice.detail",
      { invoice: id }
    );
    call("billing.invoice.issue", { invoice: id, version: document.version });
  }
};

/** The evenings the till was counted, back from yesterday: what was in it was found in it. */
const closeTills = ({ call, plan }: SampleTools, days: number): void => {
  for (let ago = days; ago > 0; ago -= 1)
    plan(-ago, "19:30", () => {
      const { tills } = call<{
        tills: {
          summary: { session: SampleRow; expected: number };
          comparisons: { label: string; expected: number }[];
        }[];
      }>("treasury.session.read");
      call("treasury.session.close", {
        counts: tills.map(({ comparisons, summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
          comparisons: comparisons.map((card) => ({
            ...card,
            reported: card.expected,
          })),
        })),
      });
    });
};

export type { SampleRow, TripSampleExtra, TripSampleScript, Values };
export { closeTills, issueInvoices, lira, nationalId, sampleTools };
