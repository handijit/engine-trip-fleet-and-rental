/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "party",
  "attachments",
  "vehicles",
  "upkeep",
  "rates",
  "stock",
  "outputs",
  "dashboard",
  "transfer",
  "sample",
  "shell",
] as const;

type TripModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  party: "core",
  attachments: "core",
  vehicles: "party",
  upkeep: "vehicles",
  rates: "vehicles",
  stock: "vehicles",
  outputs: "core",
  dashboard: "core",
  transfer: "core",
});

export type { TripModule };
export { MODULE_LIST, MODULE_NEEDS };
