import { todayIso } from "@handijitcom/app-kit";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import {
  DOCUMENT_CATEGORIES,
  RENTAL_PAPERS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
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

const HANDOVER_FILES = ["Fotoğraf", "İmzalı belge", "Diğer"].map((value) => ({
  value,
  label: value,
}));
/** The kinds of papers each record's files are named by; a vehicle's are the rest's. */
const CATEGORIES: Readonly<
  Record<string, readonly { readonly value: string; readonly label: string }[]>
> = {
  "party.account": CUSTOMER_FILES,
  [TRIP_RECORD_TYPES.contract]: RENTAL_PAPERS,
  [TRIP_RECORD_TYPES.handover]: HANDOVER_FILES,
};

/** Belgeler: the files kept beside a record. */
const FilesTab = ({
  type,
  id,
  title = "Belgeler",
  category,
  onChange,
}: {
  readonly type: string;
  readonly id: string;
  readonly title?: string;
  /** What a file added here is, where the page asks for one kind of paper. */
  readonly category?: string;
  readonly onChange?: () => void;
}): ReactElement | null => {
  const files = useAttachments();
  return files === null ? null : (
    <AttachmentPanel
      api={files}
      entity={{ type, id }}
      categories={[...(CATEGORIES[type] ?? VEHICLE_FILES)]}
      title={title}
      {...(category === undefined ? {} : { defaultCategory: category })}
      today={todayIso()}
      hasOpenButton
      // The record's next step is the page's main button.
      isAddPrimary={false}
      {...(onChange === undefined ? {} : { onChange })}
    />
  );
};

export { FilesTab };
