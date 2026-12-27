// The statements a piece of work runs, and which of their steps go through a whole table.
import { StatementSync } from "node:sqlite";

import type { DataContext } from "@handijitcom/data/sqlite";
import { onTestFinished } from "vitest";

/** Every statement run while `work` does. */
const askedDuring = (work: () => void): ReadonlySet<string> => {
  const asked = new Set<string>();
  const { all, get, run } = StatementSync.prototype;
  const stop = (): void => {
    Object.assign(StatementSync.prototype, { all, get, run });
  };
  onTestFinished(stop);
  const watched = (answer: (...params: never[]) => unknown) =>
    function (this: StatementSync, ...params: never[]): unknown {
      asked.add(this.sourceSQL);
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
    [...askedDuring(work)]
      .filter((sql) => !WRITTEN.test(sql))
      .flatMap((sql) =>
        (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[])
          .filter(({ detail }) => isWhole(detail))
          .map(({ detail }) => detail.replace(/ USING .*$/u, ""))
      )
  ),
];

export { wholeReads };
