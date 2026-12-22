import { todayIso } from "@handijitcom/app-kit";
import { WriteButton } from "@handijitcom/app-kit/react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import {
  DOCUMENT_CATEGORIES,
  RENTAL_PAPERS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { Alert, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { act, useAttachments } from "../kit";

const PHOTO = "Fotoğraf";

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

/** Papers a vehicle still lacks, each added with one press as what it is. */
const MissingPapers = ({
  title,
  id,
  missing,
  onAdded,
}: {
  readonly title: string;
  /** The stock vehicle. */
  readonly id: string;
  readonly missing: readonly string[];
  readonly onAdded: () => void;
}): ReactElement => {
  const files = useAttachments();
  const add = (category: string): void =>
    void act(async () => {
      const outcomes = await (files as AttachmentApi).pick({
        entity: { type: TRIP_RECORD_TYPES.stockVehicle, id },
        category,
        ...(category === PHOTO ? { purpose: "photo" as const } : {}),
      });
      for (const outcome of outcomes)
        if (outcome.status === "rejected")
          toast.error(`${outcome.fileName}: ${outcome.message}`);
      if (outcomes.some(({ status }) => status !== "rejected")) onAdded();
    });
  return (
    <Alert tone="warning" title={title}>
      {files === null ? (
        missing.join(", ")
      ) : (
        <span className="trip-row-actions">
          {missing.map((category) => (
            <WriteButton
              type="button"
              key={category}
              variant={UIVariant.SECONDARY}
              size={UISize.SMALL}
              onClick={() => add(category)}
            >
              {`${category} ekle`}
            </WriteButton>
          ))}
        </span>
      )}
    </Alert>
  );
};

export { FilesTab, MissingPapers };
