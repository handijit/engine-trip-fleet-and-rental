import { useFormSave } from "@handijitcom/app-kit/program-react";
import { todayIso } from "@handijitcom/app-kit";
import { WriteButton, WriteFormDialog } from "@handijitcom/app-kit/react";
import { hasFile } from "@handijitcom/domain-attachment";
import type {
  AttachmentApi,
  AttachmentDocument,
} from "@handijitcom/domain-attachment";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import {
  DOCUMENT_CATEGORIES,
  FRESH_REPORT,
  REPORT,
  REPORT_DATE,
  RENTAL_PAPERS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { act, DayField, TextField, useAttachments } from "../kit";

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

/** Records with papers followed by their number and days: these may stand without their file. */
const FOLLOWED: ReadonlySet<string> = new Set([
  "party.account",
  TRIP_RECORD_TYPES.appraisal,
  TRIP_RECORD_TYPES.stockVehicle,
  TRIP_RECORD_TYPES.vehicle,
]);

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
      canAddWithoutFile={FOLLOWED.has(type)}
      // The record's next step is the page's main button.
      isAddPrimary={false}
      {...(onChange === undefined ? {} : { onChange })}
    />
  );
};

/** An expert's report in the file: the sale asks for its day, the protocol prints its number. */
const ReportDialog = ({
  files,
  report,
  onClose,
}: {
  readonly files: AttachmentApi;
  readonly report: AttachmentDocument;
  /** Closed, with or without the day: the file itself is there. */
  readonly onClose: () => void;
}): ReactElement => {
  const [number, setNumber] = useState(report.number);
  const [day, setDay] = useState(report.issuedOn);
  const save = useFormSave([]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Ekspertiz raporu bilgileri"
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          files.update({
            documentId: report.id,
            version: report.version,
            patch: { number, issuedOn: day },
          })
        );
        if (isDone) onClose();
      }}
      size="compact"
      testId="report-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DayField label="Raporun günü" value={day} onChange={setDay} />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField label="Rapor no" value={number} onChange={setNumber} />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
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
  const [report, setReport] = useState<AttachmentDocument | null>(null);
  const entity = { type: TRIP_RECORD_TYPES.stockVehicle, id };
  const add = async (api: AttachmentApi, category: string): Promise<void> => {
    const purpose = category === PHOTO ? { purpose: "photo" as const } : {};
    // One written down without its file takes the file; a new report is a paper of its own.
    const waiting =
      category === REPORT
        ? undefined
        : (await api.list(entity)).find(
            (each) => each.category === category && !hasFile(each)
          );
    const outcomes =
      waiting === undefined
        ? await api.pick({ entity, category, ...purpose })
        : [
            await api.pickVersion({
              documentId: waiting.id,
              version: waiting.version,
              ...purpose,
            }),
          ].filter((outcome) => outcome !== null);
    let added: AttachmentDocument | null = null;
    for (const outcome of outcomes)
      if (outcome.status === "rejected")
        toast.error(`${outcome.fileName}: ${outcome.message}`);
      else if (outcome.status === "existing")
        toast.error(
          `Bu dosya zaten ekli: ${outcome.document.category || outcome.document.title}. Başka bir dosya seçin.`
        );
      else added = outcome.document;
    if (added === null) return;
    if (category === REPORT) setReport(added);
    else onAdded();
  };
  /** What a missing paper asks for: a file of its kind, or the day of the report already there. */
  const askFor = (
    paper: string
  ): { label: string; run: () => Promise<void> } => {
    const api = files as AttachmentApi;
    if (paper === REPORT_DATE)
      return {
        label: "Ekspertiz raporunun tarihini yaz",
        run: () =>
          act(async () => {
            const known = await api.list(entity);
            setReport(known.find((each) => each.category === REPORT) ?? null);
          }),
      };
    return {
      label:
        paper === FRESH_REPORT ? "Yeni ekspertiz raporu ekle" : `${paper} ekle`,
      run: () => act(() => add(api, paper === FRESH_REPORT ? REPORT : paper)),
    };
  };
  return (
    <Alert tone="warning" title={title}>
      {files === null ? (
        missing.join(", ")
      ) : (
        <>
          {missing.includes(FRESH_REPORT) && (
            <p>
              Dosyadaki rapor eski: noter gününden önceki 10 gün içinde alınmış
              olmalı.
            </p>
          )}
          <span className="trip-row-actions">
            {missing.map(askFor).map(({ label, run }) => (
              <WriteButton
                type="button"
                key={label}
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={run}
              >
                {label}
              </WriteButton>
            ))}
          </span>
          {/* On the page itself: the browser stops the submit of a form that stands in another form. */}
          {report !== null &&
            createPortal(
              <span onSubmit={(event) => event.stopPropagation()}>
                <ReportDialog
                  files={files}
                  report={report}
                  onClose={() => {
                    setReport(null);
                    onAdded();
                  }}
                />
              </span>,
              document.body
            )}
        </>
      )}
    </Alert>
  );
};

export { FilesTab, MissingPapers };
