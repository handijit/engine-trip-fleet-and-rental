import {
  defineTripProgram,
  MODULE_LIST,
} from "@handijitcom/engine-trip-fleet-and-rental";

/** Set by the build (`HOST_PART`); a test that reads this file has the whole host. */
declare const __HOST_PART__: string | undefined;

/** The modules no program has beside the other's: each of the two is sold on its own. */
const ONLY_IN: Readonly<Record<string, readonly string[]>> = {
  rental: ["rates", "rental", "charges"],
  gallery: ["staff", "stock", "wanted", "deals"],
};

/** The program this build is: "rental" or "gallery" alone, or both ("") in one window. */
export const PART = typeof __HOST_PART__ === "undefined" ? "" : __HOST_PART__;

const left = Object.entries(ONLY_IN).flatMap(([part, modules]) =>
  PART === "" || part === PART ? [] : modules
);

/** The host's program: every module of the engine on, or those of one of the two programs. */
export const PROGRAM = defineTripProgram({
  id: "engine-trip-fleet-and-rental-host",
  name: "Han Dijit Trip Host",
  glyph: "program-frame",
  modules: MODULE_LIST.filter((module) => !left.includes(module)),
});
