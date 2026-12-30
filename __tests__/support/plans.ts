// The statements a piece of work runs, and which of their steps go through a whole table.
import { StatementSync } from "node:sqlite";

import type { DataContext } from "@handijitcom/data/sqlite";
import { onTestFinished } from "vitest";

/** Every statement run while `work` does, with how many times. */
const askedDuring = (work: () => void): ReadonlyMap<string, number> => {
  const asked = new Map<string, number>();
  const { all, get, run } = StatementSync.prototype;
  const stop = (): void => {
    Object.assign(StatementSync.prototype, { all, get, run });
  };
  onTestFinished(stop);
  const watched = (answer: (...params: never[]) => unknown) =>
    function (this: StatementSync, ...params: never[]): unknown {
      asked.set(this.sourceSQL, (asked.get(this.sourceSQL) ?? 0) + 1);
      return answer.apply(this, params);
    };
  Object.assign(StatementSync.prototype, {
    all: watched(all as never),
    get: watched(get as never),
    run: watched(run as never),
  });
  work();
  stop();
  return asked;
};

/** A search by what every row shares goes through them all, as a scan does. */
const SHARED = /^(?:.*_)?(?:type|kind|status|stage|deleted_at)$/u;
const isWhole = (step: string): boolean => {
  if (step.startsWith("SCAN ")) return true;
  const by = /^SEARCH .*\(([^()]*)\)$/u.exec(step)?.[1];
  return (
    by !== undefined &&
    by
      .split(" AND ")
      .every((term) => SHARED.test(term.replace(/[=<>].*$/u, "")))
  );
};

/**
 * A row written from values reads nothing: its plan names the tables that point at it, which SQLite
 * goes through only while a broken reference waits to be mended.
 */
const WRITTEN = /^\s*INSERT [^(]*\([^)]*\)\s*VALUES/u;

/** The steps of what `work` asks that go through a table whole, each once, without its index. */
const wholeReads = (
  db: DataContext["db"],
  work: () => void
): readonly string[] => [
  ...new Set(
    [...askedDuring(work).keys()]
      .filter((sql) => !WRITTEN.test(sql))
      .flatMap((sql) =>
        (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[])
          .filter(({ detail }) => isWhole(detail))
          .map(({ detail }) => detail.replace(/ USING .*$/u, ""))
      )
  ),
];

type Step = {
  readonly id: number;
  readonly parent: number;
  readonly detail: string;
};
const isTable = ({ detail }: Step): boolean =>
  /^(?:SCAN|SEARCH) /u.test(detail);

/** A statement asked more often than a page's own few is asked for each row of it. */
const FEW = 3;

/**
 * The steps `work` repeats for each row that go through a table whole, or build an index for it: of a
 * subquery that names the row, of a join's later tables, and of a statement asked for every row.
 * Each with the index it takes.
 */
const rowReads = (
  db: DataContext["db"],
  work: () => void
): readonly string[] => [
  ...new Set(
    [...askedDuring(work)]
      .filter(([sql]) => !WRITTEN.test(sql))
      .flatMap(([sql, times]) => {
        const steps = db
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .all() as unknown as Step[];
        const byId = new Map(steps.map((step) => [step.id, step]));
        const isOfRow = (step: Step): boolean => {
          if (times > FEW) return true;
          for (
            let at: Step | undefined = step;
            at !== undefined;
            at = byId.get(at.parent)
          ) {
            const { id, parent } = at;
            if (
              at.detail.startsWith("CORRELATED") ||
              (isTable(at) &&
                steps.some(
                  (other) =>
                    other.parent === parent && other.id < id && isTable(other)
                ))
            )
              return true;
          }
          return false;
        };
        return steps
          .filter(
            (step) =>
              (isWhole(step.detail) || step.detail.includes("AUTOMATIC")) &&
              isOfRow(step)
          )
          .map(({ detail }) => detail);
      })
  ),
];

export { rowReads, wholeReads };
