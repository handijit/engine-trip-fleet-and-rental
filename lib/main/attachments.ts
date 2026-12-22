import { join } from "node:path";

import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { Handlers } from "@handijitcom/electron/main";
import {
  createAttachmentDispatcher,
  createRecordsOverData,
} from "@handijitcom/domain-attachment";
import {
  createAttachmentPageService,
  createNativeImageCodec,
} from "@handijitcom/domain-attachment/electron";
import {
  createAttachmentService,
  createFileStore,
} from "@handijitcom/domain-attachment/node";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-trip-fleet-and-rental";
import { app, nativeImage, shell } from "electron";
import { z } from "zod";

type Extension = NonNullable<ProgramOptions["extension"]>;
type Context = Parameters<Extension["handlers"]>[0];

/**
 * What the licence guard knows the files' writes by: reads and writes travel on one channel, and a
 * read-only program still opens its files.
 */
const ATTACHMENTS_WRITE = "attachments:write";

/** One channel: a method of the attachment page service with its arguments. */
const ATTACHMENTS_CONTRACT = {
  invoke: {
    [ATTACHMENTS_CHANNEL]: {
      input: z.object({
        method: z.string().min(1).max(60),
        args: z.array(z.unknown()).max(8),
      }),
      output: z.unknown(),
    },
  },
  events: {},
} as const;

/** The files kept beside a vehicle or a customer: main keeps them, the data process keeps their records. */
const attachmentsHandlers = ({
  data,
  dialog,
  folders,
  guard,
  window,
}: Context): Handlers<typeof ATTACHMENTS_CONTRACT> => {
  const service = createAttachmentService({
    records: createRecordsOverData({
      request: (message) => data.request(message),
    }),
    files: createFileStore({ directory: folders.attachments }),
    codec: createNativeImageCodec(nativeImage as never, {
      platform: process.platform,
    }),
    openDirectory: join(app.getPath("userData"), "acilan-belgeler"),
    timeZone: "Europe/Istanbul",
  });
  const dispatch = createAttachmentDispatcher(
    createAttachmentPageService({ service, dialog, shell, window }),
    { readOnly: () => guard.check(ATTACHMENTS_WRITE) !== null }
  );
  return {
    [ATTACHMENTS_CHANNEL]: ({ args, method }) => dispatch(method, args),
  };
};

/** The channel as `startProgram`'s extension. */
const attachmentsExtension = {
  contract: ATTACHMENTS_CONTRACT,
  handlers: attachmentsHandlers,
} as unknown as Extension;

export { ATTACHMENTS_CONTRACT, ATTACHMENTS_WRITE, attachmentsExtension };
