import {
  defineTripProgram,
  OUTPUT_NAMES,
  TRIP_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { tripProgramOptions } from "@handijitcom/engine-trip-fleet-and-rental/main";
import { exposeTripProgramBridge } from "@handijitcom/engine-trip-fleet-and-rental/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineTripProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = tripProgramOptions(program);
  expect(options.channels).toEqual(TRIP_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...TRIP_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
});

it("exposes one bridge, window.desktop", () => {
  exposeTripProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
