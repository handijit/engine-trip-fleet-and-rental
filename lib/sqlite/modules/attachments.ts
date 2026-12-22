import { attachmentOps } from "@handijitcom/domain-attachment";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { TripWorld } from "../world";

/**
 * `attachments`: the records of the files kept beside a vehicle or a customer. Main's attachment
 * service keeps the files and asks for these over its own channel (`ATTACHMENT_RECORDS_CHANNEL`).
 */
const attachmentsModule = ({ program, services }: TripWorld): OperationTable =>
  program.isModuleOn("attachments")
    ? (attachmentOps(services.attachments) as OperationTable)
    : {};

export { attachmentsModule };
