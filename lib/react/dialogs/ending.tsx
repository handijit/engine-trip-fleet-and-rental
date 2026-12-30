import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { AcceptedAnswers, FormRead } from "@handijitcom/app-kit/react";
import {
  Alert,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { MoneyField, moneyText, TextField, useAskedSave } from "../kit";

type Left = "given" | "kept";
const LEFT: readonly { readonly value: Left; readonly label: string }[] = [
  { value: "given", label: "Geri verdim" },
  { value: "kept", label: "Hesabında kalsın" },
];

/** What the person decided as a record ends. */
type Ended = {
  /** Empty when none is written. */
  readonly reason: string;
  readonly cut: number;
  readonly giveBack: boolean;
} & AcceptedAnswers;

/**
 * A record that ends without its vehicle being given, or a delivery written by mistake: why, when
 * the person cares to say, and where the money taken for it goes. That one is never assumed.
 */
const EndingDialog = ({
  title,
  submitLabel,
  note,
  paid = 0,
  cut,
  reads = [],
  onEnd,
  onClose,
  testId,
}: {
  readonly title: string;
  readonly submitLabel: string;
  /** What it does, said before it is done. */
  readonly note?: string | undefined;
  /** What was taken for it and still stands. */
  readonly paid?: number;
  /** What may be kept of it, by the field the operation knows it by. */
  readonly cut?: {
    readonly field: string;
    readonly label: string;
    readonly hint?: string | undefined;
  };
  readonly reads?: readonly FormRead[];
  /** Does it, says it and closes the dialog; a refusal stays on it. */
  readonly onEnd: (ended: Ended) => Promise<unknown>;
  readonly onClose: () => void;
  readonly testId: string;
}): ReactElement => {
  const [reason, setReason] = useState("");
  const [kept, setKept] = useState<number | null>(null);
  const [left, setLeft] = useState<Left | null>(null);
  const save = useAskedSave([
    "reason",
    "left",
    ...(cut === undefined ? [] : [cut.field]),
  ]);
  const rest = Math.max(0, paid - (kept ?? 0));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={title}
      submitLabel={submitLabel}
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || kept !== null || left !== null}
      reads={[...reads]}
      error={save.error}
      onSubmit={async () => {
        await save.run(
          (yes) =>
            onEnd({
              reason,
              cut: kept ?? 0,
              giveBack: left === "given",
              ...yes,
            }),
          rest > 0 && left === null
            ? [{ field: "left", message: "Paranın ne olduğunu seçin." }]
            : []
        );
      }}
      size="compact"
      testId={testId}
    >
      <FormGrid>
        {note !== undefined && (
          <FormGridItem span={12}>
            <Alert tone="info">{note}</Alert>
          </FormGridItem>
        )}
        {paid > 0 && cut !== undefined && (
          <FormGridItem span={12}>
            <MoneyField
              label={cut.label}
              value={kept}
              onChange={setKept}
              error={save.fieldError(cut.field)}
              hint={[`Alınan ${moneyText(paid) as string}.`, cut.hint]
                .filter(Boolean)
                .join(" ")}
            />
          </FormGridItem>
        )}
        {rest > 0 && (
          <FormGridItem span={12}>
            <Field
              label={`Müşterinin ${moneyText(rest) as string} parası`}
              isRequired
              error={save.fieldError("left")}
              hint="Geri verdiyseniz alındığı kasadan ya da bankadan düşülür."
            >
              {({ id }) => (
                <ChipGroup<Left>
                  id={id}
                  label="Müşterinin parası"
                  options={[...LEFT]}
                  value={left}
                  onChange={setLeft}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <TextField
            label="Neden"
            rows={2}
            placeholder="İsterseniz yazın"
            value={reason}
            error={save.fieldError("reason")}
            onChange={setReason}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { EndingDialog };
