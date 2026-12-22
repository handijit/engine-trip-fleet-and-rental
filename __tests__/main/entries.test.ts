import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ATTACHMENTS_CHANNEL,
  defineTripProgram,
  MODULE_LIST,
  OUTPUT_NAMES,
  TRIP_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { tripProgramOptions } from "@handijitcom/engine-trip-fleet-and-rental/main";
import {
  exposeTripProgramBridge,
  TRIP_PRELOAD_CHANNELS,
} from "@handijitcom/engine-trip-fleet-and-rental/preload";
import { contextBridge } from "electron";
import { describe, expect, it } from "vitest";

import { openTrip } from "../support/trip";

const identity = {
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
} as const;
const program = defineTripProgram(identity);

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

it("writes the long rentals' months every night, in a program that rents", async () => {
  const asked: string[] = [];
  const data = {
    request: ({ channel }: { channel: string }) => {
      asked.push(channel);
      return Promise.resolve({ ok: true, value: { created: 0 } });
    },
  };
  const [job, ...others] = tripProgramOptions(program).jobs(data as never);
  expect(others).toEqual([]);
  await job?.run(undefined as never);
  expect(asked).toEqual(["rental.longTerm.accrue"]);
  const gallery = defineTripProgram({
    ...identity,
    modules: MODULE_LIST.filter(
      (module) => !["rates", "rental", "charges"].includes(module)
    ),
  });
  expect(tripProgramOptions(gallery).jobs(data as never)).toEqual([]);
});

describe("the files kept beside a vehicle", () => {
  it("are kept by main, their records by the data process; a read-only program only opens them", async () => {
    const trip = openTrip();
    const car = trip.stock();
    const folder = mkdtempSync(join(tmpdir(), "files-"));
    const paper = join(folder, "ruhsat.pdf");
    writeFileSync(paper, "%PDF-1.4\n%%EOF\n");
    let isReadOnly = false;
    const options = tripProgramOptions(program);
    const handlers = options.extension?.handlers({
      data: {
        request: ({ channel, input }: { channel: string; input: unknown }) =>
          Promise.resolve(trip.answer(channel, input)),
      },
      dialog: {
        showOpenDialog: () =>
          Promise.resolve({ canceled: false, filePaths: [paper] }),
      },
      folders: { folder, attachments: folder, backups: folder },
      guard: {
        check: (channel: string) =>
          isReadOnly && [...options.writeChannels].includes(channel)
            ? { ok: false, code: "READ_ONLY", message: "Salt okunur" }
            : null,
      },
      window: () => null,
    } as never) as unknown as Record<
      string,
      (input: object) => Promise<{ ok: boolean; value?: unknown[] }>
    >;
    const call = handlers[ATTACHMENTS_CHANNEL] as (
      input: object
    ) => Promise<{ ok: boolean; value?: unknown[] }>;
    const entity = { type: "trip.stock_vehicle", id: car.id };
    const pick = {
      method: "pick",
      args: [{ entity, category: "Ruhsat" }],
    };
    expect(await call(pick)).toMatchObject({ ok: true });
    const list = { method: "list", args: [entity] };
    expect((await call(list)).value).toHaveLength(1);
    const [stored] = readdirSync(folder).filter(
      (name) => name.endsWith(".pdf") && name !== "ruhsat.pdf"
    );
    expect(readFileSync(join(folder, stored as string), "utf8")).toContain(
      "PDF"
    );
    expect(
      trip.call<{ missingFile: string[] }>("stock.summary", {
        vehicle: car.id,
      }).missingFile
    ).toEqual(["Ekspertiz raporu", "Fotoğraf"]);
    isReadOnly = true;
    expect((await call(list)).value).toHaveLength(1);
    expect(await call(pick)).toMatchObject({
      ok: false,
      error: { code: "READ_ONLY" },
    });
  });

  it("are not there in a program without the module", () => {
    const options = tripProgramOptions(
      defineTripProgram({
        ...identity,
        modules: MODULE_LIST.filter((module) => module !== "attachments"),
      })
    );
    expect(options.extension).toBeUndefined();
  });
});

it("exposes one bridge, window.desktop, with main's channel for the files", () => {
  exposeTripProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
  expect(Object.keys(TRIP_PRELOAD_CHANNELS.invoke)).toEqual([
    ATTACHMENTS_CHANNEL,
  ]);
});
