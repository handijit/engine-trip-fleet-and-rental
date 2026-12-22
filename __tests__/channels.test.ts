/// <reference types="vite/client" />
// Main passes on only the channels of the list; the engine's other tests call the data process
// directly and would not see one left out.
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import {
  SETTING_DEFAULTS,
  TRIP_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { expect, it } from "vitest";

import { openTrip } from "./support/trip";

it("lists every operation of the data process, and the screens call only listed ones", () => {
  const { engine } = openTrip();
  expect(
    auditEngineChannels({
      channels: TRIP_CHANNELS,
      operations: engine().ops,
      pages: import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
        query: "?raw",
        import: "default",
        eager: true,
      }),
      // Two terms are called as their modules are.
      names: [
        ...Object.keys(SETTING_DEFAULTS),
        "staff.plural",
        "wanted.plural",
      ],
    })
  ).toEqual([]);
});
