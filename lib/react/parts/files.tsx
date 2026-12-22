import { todayIso } from "@handijitcom/app-kit";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { DOCUMENT_CATEGORIES } from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReactElement } from "react";

import { useAttachments } from "../kit";

const VEHICLE_FILES = DOCUMENT_CATEGORIES.map(({ value }) => ({
  value,
  label: value,
}));
const CUSTOMER_FILES = [
  "Kimlik ya da pasaport",
  "Ehliyet",
  "Sözleşme",
  "Diğer",
].map((value) => ({ value, label: value }));

/** Belgeler: the files kept beside a vehicle or a customer. */
const FilesTab = ({
  type,
  id,
  onChange,
}: {
  readonly type: string;
  readonly id: string;
  readonly onChange?: () => void;
}): ReactElement | null => {
  const files = useAttachments();
  return files === null ? null : (
    <AttachmentPanel
      api={files}
      entity={{ type, id }}
      categories={type === "party.account" ? CUSTOMER_FILES : VEHICLE_FILES}
      title="Belgeler"
      today={todayIso()}
      hasOpenButton
      // The record's next step is the page's main button.
      isAddPrimary={false}
      {...(onChange === undefined ? {} : { onChange })}
    />
  );
};

export { FilesTab };
