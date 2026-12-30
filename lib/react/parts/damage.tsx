import {
  ContentCard,
  LeaveQuestion,
  PatternState,
  useAppKit,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import { formatDay } from "@handijitcom/app-kit";
import type { DamageMark, VehicleBody } from "@handijitcom/domain-vehicle";
import {
  DamageEditor,
  DamageList,
  DamageSketch,
  draftsOf,
} from "@handijitcom/domain-vehicle/react";
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  Input,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";
import { useState } from "react";

import { act } from "../kit";

type Damage = {
  readonly body: VehicleBody | null;
  readonly marks: readonly DamageMark[];
};
type Drafts = ComponentProps<typeof DamageEditor>["value"];

/** The marks being written, as an operation takes them. */
const marksOf = (drafts: Drafts): readonly object[] =>
  drafts.map(
    ({ id, version, partCode, kind, size, point, thicknessUm, note }) => ({
      id,
      ...(version === undefined ? {} : { version }),
      partCode,
      kind,
      size,
      point,
      thicknessUm,
      note,
    })
  );

/** Krokiyi düzenle: the vehicle's marks on the page itself, saved together. */
const DamageForm = ({
  vehicle,
  title,
  damage,
  onClose,
  onSaved,
}: {
  readonly vehicle: string;
  readonly title: string;
  readonly damage: Damage;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  // What a delivery or another record found stays as it wrote it; it is only repaired.
  const own = damage.marks.filter(({ source }) => source.id === vehicle);
  const known = damage.marks.filter(({ source }) => source.id !== vehicle);
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(own));
  const [isDirty, setDirty] = useState(false);
  const save = useFormSave();
  const { unsavedWork } = useAppKit().labels;
  const [isLeaving, setLeaving] = useState(false);
  const submit = async (): Promise<void> => {
    const isDone = await save.run(() =>
      call("vehicles.damage.mark", {
        vehicle,
        marks: marksOf(drafts),
        removed: own
          .filter((mark) => !drafts.some(({ id }) => id === mark.id))
          .map(({ id, version }) => ({ id, version })),
      })
    );
    if (!isDone) return;
    toast.success("Hasar krokisi kaydedildi.");
    onSaved();
  };
  return (
    <ContentCard
      title={title}
      actions={
        <>
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => {
              if (isDirty) setLeaving(true);
              else onClose();
            }}
          >
            Vazgeç
          </Button>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            isLoading={save.isSaving}
            onClick={() => submit()}
          >
            Krokiyi kaydet
          </WriteButton>
        </>
      }
      testId="damage-form"
    >
      <LeaveQuestion isDirty={isDirty} />
      {isLeaving && (
        <ConfirmDialog
          isOpen
          variant="warning"
          title={unsavedWork.title}
          description={unsavedWork.description}
          confirmLabel={unsavedWork.confirm}
          cancelLabel={unsavedWork.cancel}
          onClose={() => setLeaving(false)}
          onConfirm={onClose}
        />
      )}
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      <DamageEditor
        body={damage.body}
        known={known}
        value={drafts}
        onChange={(value) => {
          setDirty(true);
          setDrafts(value);
        }}
        withPaint
      />
    </ContentCard>
  );
};

/** Hasar onarıldı: closed from now on, with what was done. */
const RepairDialog = ({
  mark,
  onClose,
  onSaved,
}: {
  readonly mark: DamageMark;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [note, setNote] = useState("");
  const save = useFormSave();
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Hasar onarıldı"
      description="Krokiden kalkar; geçmişte durur."
      submitLabel="Onarıldı"
      isSubmitting={save.isSaving}
      isDirty={note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("vehicles.damage.repair", {
            mark: mark.id,
            version: mark.version,
            note,
          })
        );
        if (!isDone) return;
        toast.success("Hasar onarıldı.");
        onSaved();
      }}
      size="compact"
      testId="repair-dialog"
    >
      <Field label="Ne yapıldı?">
        {(props) => (
          <Input
            {...props}
            value={note}
            placeholder="Boyacıda düzeltildi"
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

/** Hasar: the sketch with today's damage and paint, and what was repaired before. */
const DamageTab = ({
  vehicle,
  round,
  title = "Hasar",
  isDrawing,
  onDrawing,
  onChanged,
}: {
  readonly vehicle: string;
  readonly round: number;
  readonly title?: string;
  readonly isDrawing: boolean;
  readonly onDrawing: (isDrawing: boolean) => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [repairing, setRepairing] = useState<DamageMark | null>(null);
  const load = useLoad(
    () =>
      call<Damage>("vehicles.damage.read", {
        vehicle,
        withClosed: true,
      }),
    [vehicle, round]
  );
  const marks = load.data?.marks ?? [];
  const open = marks.filter(({ closedAt }) => closedAt === null);
  const repaired = marks.filter(({ closedBy }) => closedBy === "repair");
  const body = load.data?.body ?? null;
  const done = (): void => {
    onDrawing(false);
    setRepairing(null);
    onChanged();
  };
  if (isDrawing && load.data !== null)
    return (
      <DamageForm
        vehicle={vehicle}
        title={title}
        damage={{ body, marks: open }}
        onClose={() => onDrawing(false)}
        onSaved={done}
      />
    );
  return (
    <>
      <ContentCard
        title={title}
        actions={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            reads={[load]}
            onClick={() => onDrawing(true)}
          >
            Krokiyi düzenle
          </WriteButton>
        }
        testId="damage"
      >
        {load.data === null ? (
          <PatternState
            isLoading={load.error === null}
            error={load.error}
            onRetry={load.reload}
          >
            {null}
          </PatternState>
        ) : (
          <>
            <DamageSketch body={body} marks={open} />
            <DamageList
              body={body}
              marks={open}
              isDrawn
              detail={(index) =>
                `${formatDay((open[index] as DamageMark).foundAt)} tarihinde yazıldı`
              }
              actions={(index, { sign, part }) => (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  aria-label={`${sign} ${part}: onarıldı`}
                  onClick={() => setRepairing(open[index] as DamageMark)}
                >
                  Onarıldı
                </WriteButton>
              )}
            />
          </>
        )}
      </ContentCard>
      {repaired.length > 0 && (
        <ContentCard title="Onarılanlar" testId="repaired">
          <DamageList
            body={body}
            marks={repaired}
            detail={(index) => {
              const mark = repaired[index] as DamageMark;
              return [
                `${formatDay(mark.closedAt)} tarihinde onarıldı`,
                mark.closeNote,
              ]
                .filter(Boolean)
                .join(" · ");
            }}
            actions={(index, { sign, part }) => {
              const mark = repaired[index] as DamageMark;
              return (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  aria-label={`${sign} ${part}: yeniden aç`}
                  onClick={() =>
                    act(async () => {
                      await call("vehicles.damage.reopen", {
                        mark: mark.id,
                        version: mark.version,
                      });
                      toast.success("Hasar yeniden açıldı.");
                      onChanged();
                    })
                  }
                >
                  Yeniden aç
                </WriteButton>
              );
            }}
          />
        </ContentCard>
      )}
      {repairing !== null && (
        <RepairDialog
          mark={repairing}
          onClose={() => setRepairing(null)}
          onSaved={done}
        />
      )}
    </>
  );
};

export type { Damage, Drafts };
export { DamageTab, marksOf };
