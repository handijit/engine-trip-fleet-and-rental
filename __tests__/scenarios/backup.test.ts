import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { BackupSettings } from "@handijitcom/data/node";
import { createBackupService } from "@handijitcom/data/node";
import { exportTables } from "@handijitcom/data/sheet";
import { createRecordsOverData } from "@handijitcom/domain-attachment";
import {
  backupAttachments,
  createAttachmentService,
  createFileStore,
} from "@handijitcom/domain-attachment/node";
import { describe, expect, it } from "vitest";

import { openTrip } from "../support/trip";
import type { Trip } from "../support/trip";

const folderOf = (trip: Trip): string => join(trip.directory, "ekler");
const backupOf = (trip: Trip): ReturnType<typeof createBackupService> => {
  let settings: BackupSettings = {
    autoEnabled: true,
    keepAuto: 14,
    extraFolder: null,
    lastAutoAt: null,
    extraFolderError: null,
  };
  return createBackupService({
    data: trip.data as never,
    backupDirectory: join(trip.directory, "backups"),
    program: { slug: "deneme", productName: "Deneme", version: "1.0.0" },
    extension: "hdyedek",
    settings: {
      get: () => settings,
      set: (patch) => Promise.resolve((settings = { ...settings, ...patch })),
    },
    attachments: backupAttachments({ directory: folderOf(trip) }),
  });
};
const filesOf = (trip: Trip): Record<string, string> =>
  Object.fromEntries(
    readdirSync(folderOf(trip), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(({ name }) => [
        name,
        readFileSync(join(folderOf(trip), name)).toString("base64"),
      ])
  );
/** The smallest picture there is. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

// The engine names no file itself (`ATTACHMENT_MODULE` does): if that ever stops, or a table of
// the engine's own begins to hold files, this is what fails.
describe("a backup", () => {
  it("brings back every type of file, the photo of a damage and the damage itself", async () => {
    const [trip, other] = [openTrip(), openTrip()];
    const clio = trip.vehicle(trip.vehicleClass("Ekonomi"));
    const veli = trip.customer("Veli Can");
    trip.call("vehicles.damage.mark", {
      vehicle: clio.id,
      marks: [{ partCode: "hood", kind: "scratched", size: "small" }],
    });
    const zip = (cell: string): Promise<Uint8Array> =>
      Promise.resolve(
        exportTables(
          [
            {
              name: "Liste",
              columns: [{ header: "Ad", kind: "text" }],
              rows: [[cell]],
            },
          ],
          "xlsx"
        )
      );
    const chosen = join(trip.directory, "chosen");
    for (const folder of [chosen, folderOf(trip), folderOf(other)])
      mkdirSync(folder, { recursive: true });
    const put = (files: Record<string, Uint8Array | string>): string[] =>
      Object.entries(files).map(([name, content]) => {
        writeFileSync(join(chosen, name), content);
        return join(chosen, name);
      });
    const service = createAttachmentService({
      records: createRecordsOverData({
        request: (message) => trip.data.request(message as never),
      }),
      files: createFileStore({ directory: folderOf(trip) }),
      openDirectory: join(trip.directory, "opened"),
      timeZone: "Europe/Istanbul",
    });
    const attached = [
      ...(await service.attachFiles({
        entity: { type: "party.account", id: veli.id },
        paths: put({
          "sozlesme.docx": await zip("Sözleşme"),
          "liste.xlsx": await zip("Liste"),
          "not.txt": "Araç cuma günü teslim edilecek.\n",
          "e-fatura.xml": '<?xml version="1.0" encoding="UTF-8"?><Invoice/>',
          "ehliyet.pdf": "%PDF-1.4\n%%EOF\n",
        }),
      })),
      ...(await service.attachFiles({
        entity: { type: "trip.vehicle", id: clio.id },
        category: "Hasar fotoğrafı",
        paths: put({ "kaput-cizik.png": PNG }),
      } as never)),
    ];
    expect(attached.map(({ status }) => status)).toEqual(
      attached.map(() => "added")
    );
    const files = filesOf(trip);
    for (const type of ["docx", "xlsx", "txt", "xml", "pdf", "png"])
      expect(
        Object.keys(files).filter((name) => name.endsWith(`.${type}`))
      ).toHaveLength(1);

    const taken = await backupOf(trip).create("manual");
    await backupOf(other).restore(taken.path);
    expect(filesOf(other)).toEqual(files);
    expect(
      other.call("vehicles.damage.read", { vehicle: clio.id })
    ).toMatchObject({ marks: [{ partCode: "hood" }] });
  }, 30_000);
});
