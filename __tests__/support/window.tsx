import {
  EngineProvider,
  ProgramFrame,
} from "@handijitcom/app-kit/program-react";
import { ALL_RECORDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { render } from "@testing-library/react";

import { PROGRAM } from "../../host/program";
import { REF_FILTERS } from "../../lib/react/ref-filters";
import { barOf } from "../../lib/react/bar";
import { isWriteRoute, tabIdentity } from "../../lib/react/routes";
import type { Route } from "../../lib/react/routes";
import { Screen } from "../../lib/react/screen";
import type { Trip } from "./trip";

/** A screen over the world's own channels, in the program's frame; `until` keeps an answer back, or fails it. */
const show = (
  trip: Pick<Trip, "world"> & {
    readonly program?: typeof PROGRAM;
    /** The file the user picks, as its sheets are read. */
    readonly sheets?: () => unknown;
  },
  route: Route,
  until: (channel: string, input: unknown) => Promise<void> | undefined = () =>
    undefined,
  /** Told of every answer the engine gave, or of the error it refused with. */
  onAnswer: (channel: string, input: unknown, answer: unknown) => void = () =>
    undefined
): void => {
  const bridge = {
    invoke: async (
      channel: string,
      input: { channel: string; input: unknown }
    ): Promise<unknown> => {
      switch (channel) {
        case "program:invoke":
          await until(input.channel, input.input);
          try {
            const answer = trip.world.answer(input.channel, input.input);
            onAnswer(input.channel, input.input, answer);
            return answer;
          } catch (cause) {
            onAnswer(input.channel, input.input, cause);
            throw cause;
          }
        case "transfer:read-sheet":
          return Promise.resolve(trip.sheets?.());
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
      isWriteRoute={isWriteRoute}
      tabs={{ identity: tabIdentity }}
      bar={barOf(trip.program ?? PROGRAM)}
      help={[]}
      helpScreenOf={() => "today" as never}
    >
      {(now) => (
        <EngineProvider
          profile={trip.program ?? PROGRAM}
          terms={(trip.program ?? PROGRAM).lookup}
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
