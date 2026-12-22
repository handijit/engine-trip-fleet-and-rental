import { defineTripProgram } from "@handijitcom/engine-trip-fleet-and-rental";

/** The host's program: every module of the engine on. */
export const PROGRAM = defineTripProgram({
  id: "engine-trip-fleet-and-rental-host",
  name: "Han Dijit Trip Host",
  glyph: "program-frame",
});
