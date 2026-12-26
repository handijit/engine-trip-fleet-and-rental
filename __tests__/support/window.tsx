import {
  EngineProvider,
  ProgramFrame,
} from "@handijitcom/app-kit/program-react";
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { render } from "@testing-library/react";

import { PROGRAM } from "../../host/program";
import { REF_FILTERS } from "../../lib/react/ref-filters";
import type { Route } from "../../lib/react/routes";
import { Screen } from "../../lib/react/screen";
import type { Trip } from "./trip";

/** A screen over the world's own channels, in the program's frame; `until` keeps an answer back. */
const show = (
  trip: Pick<Trip, "world">,
  route: Route,
  until: (channel: string) => Promise<void> | undefined = () => undefined
): void => {
  const bridge = {
    invoke: async (
      channel: string,
      input: { channel: string; input: unknown }
    ): Promise<unknown> => {
      switch (channel) {
        case "program:invoke":
          await until(input.channel);
          return Promise.resolve(trip.world.answer(input.channel, input.input));
        case "program:info":
          return Promise.resolve({
            name: "Program",
            version: "1.0.0",
            readOnly: false,
          });
        case "encryption:state":
          return Promise.resolve({ status: "off" });
        default:
          return Promise.resolve([]);
      }
    },
  } as never;
  Object.assign(window, {
    desktop: {
      invoke: () => Promise.resolve(null),
      on: () => () => undefined,
      platform: "darwin",
    },
  });
  render(
    <ProgramFrame<Route>
      name="Program"
      glyph={"program-frame" as never}
      bridge={bridge}
      initial={route}
      items={[]}
      settings={
        { id: "settings", route: { view: "settings" }, icon: null } as never
      }
      help={[]}
      helpScreenOf={() => "today" as never}
    >
      {(now) => (
        <EngineProvider
          profile={PROGRAM}
          terms={PROGRAM.lookup}
          records={ALL_RECORDS}
          refFilters={REF_FILTERS}
        >
          <Screen route={now} bridge={bridge} />
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export { show };
