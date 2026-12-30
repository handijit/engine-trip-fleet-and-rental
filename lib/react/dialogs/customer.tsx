import { FORM_FIELDS } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DuplicateNotice,
  useNavigation,
  useShellNavigate,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useFormSave,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import {
  Button,
  formatPhone,
  FormGrid,
  FormGridItem,
  Input,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { act, useLanding, CustomerField, CustomerSelect } from "../kit";
import type { Named } from "../kit";
import type { FieldRenderer } from "../parts/fields";
import type { Route } from "../routes";

type Duplicate = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly phone: string | null;
};

/** A customer's card as `party.account:get` answers it. */
type CustomerCard = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
};

/** "Yeni müşteri" inside a form: the card is opened and chosen without leaving it. */
const AddCustomer = ({
  onAdded,
}: {
  readonly onAdded: (card: CustomerCard) => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const [isOpen, setOpen] = useState(false);
  const takeFound = ({ id }: Named): void => {
    void act(async () => {
      const card = await call<CustomerCard>("party.account:get", id);
      setOpen(false);
      onAdded(card);
    });
  };
  return (
    // Its submit is not the form's, in whose tree it stands for React.
    <span onSubmit={(event) => event.stopPropagation()}>
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.SMALL}
        onClick={() => setOpen(true)}
      >
        {`Yeni ${lower("customer")}`}
      </WriteButton>
      {/* On the page itself: the browser stops the submit of a form that stands in another form. */}
      {isOpen &&
        createPortal(
          <ProgramRecordDialog
            record="customer"
            fields={FORM_FIELDS.customerNew}
            initial={{ kind: "person" }}
            title={`Yeni ${lower("customer")}`}
            renderField={{ phone: phoneBox(takeFound) }}
            onClose={() => setOpen(false)}
            onSaved={(row) => {
              setOpen(false);
              onAdded(row as unknown as CustomerCard);
            }}
          />,
          document.body
        )}
    </span>
  );
};

/** The phone of a new card: another card with the same number is said before this one is saved. */
const PhoneBox = ({
  control,
  name,
  onChange,
  onUse,
  value,
}: Pick<
  Parameters<FieldRenderer>[0],
  "control" | "name" | "onChange" | "value"
> & {
  /** Takes the card found instead of writing a new one, or opens it. */
  readonly onUse: (found: Named) => void;
}): ReactElement => {
  const { call } = useEngine();
  const text = typeof value === "string" ? value : "";
  const isWhole = text.replace(/\D/gu, "").length >= 10;
  const found = useLoad(
    () =>
      isWhole
        ? call<readonly Duplicate[]>("party.duplicates.find", { phone: text })
        : Promise.resolve([]),
    [isWhole ? text : ""]
  );
  const same = isWhole ? (found.data ?? []) : [];
  return (
    <>
      <Input
        {...control}
        name={name}
        data-testid={`field-${name}`}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
      {same.map((row) => (
        <span key={row.id} className="trip-hint" role="status">
          {`Bu telefon ${row.name} adına kayıtlı. `}
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.XSMALL}
            onClick={() => onUse({ id: row.id, name: row.name })}
          >
            {`${row.name} kaydını kullan`}
          </Button>
        </span>
      ))}
    </>
  );
};
const phoneBox =
  (onUse: (found: Named) => void): FieldRenderer =>
  ({ control, name, onChange, value }) => (
    <PhoneBox
      control={control}
      name={name}
      value={value}
      onChange={onChange}
      onUse={onUse}
    />
  );

/** The box of a form's customer, with a new card beside it. */
const CustomerBox = ({
  control,
  known,
  label,
  onChange,
  onPick,
  value,
}: {
  readonly control: FieldChildProps;
  readonly known: Named | null;
  readonly label: string;
  readonly value: unknown;
  readonly onChange: (id: string | null) => void;
  readonly onPick?: ((customer: Named | null) => void) | undefined;
}): ReactElement => {
  const [chosen, setChosen] = useState<Named | null>(known);
  const pick = (customer: Named | null): void => {
    setChosen(customer);
    onPick?.(customer);
    onChange(customer?.id ?? null);
  };
  return (
    <span className="trip-picker">
      <CustomerSelect
        control={control}
        label={label}
        value={chosen?.id === value ? chosen : null}
        onChange={pick}
      />
      <AddCustomer onAdded={({ id, name }) => pick({ id, name })} />
    </span>
  );
};
/** How a record form draws its customer: searched, or the card opened on the spot. */
const customerBox =
  (
    known: Named | null = null,
    /** Told of the one chosen, for a field that starts with them. */
    onPick?: (customer: Named | null) => void
  ): FieldRenderer =>
  ({ control, label, onChange, value }) => (
    <CustomerBox
      onPick={onPick}
      control={control}
      known={known}
      label={label}
      value={value}
      onChange={onChange}
    />
  );

/** Yeni müşteri: saved, and a card that looks the same is offered to be made one with it. */
const NewCustomerDialog = ({
  kind,
  onClose,
}: {
  readonly kind: "person" | "company";
  readonly onClose: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const shellNavigate = useShellNavigate<Route>();
  const land = useLanding();
  return (
    <ProgramRecordDialog
      record="customer"
      fields={FORM_FIELDS.customerNew}
      initial={{ kind }}
      title={`Yeni ${lower("customer")}`}
      renderField={{
        phone: phoneBox(({ id }) => {
          onClose();
          land({ view: "customer", id });
        }),
      }}
      onClose={onClose}
      onSaved={(row) => {
        const id = String(row.id);
        onClose();
        land({ view: "customer", id });
        void call<readonly Duplicate[]>("party.duplicates.find", {
          name: String(row["name"]),
          phone: String(row["phone"]),
          exclude: id,
        }).then(
          ([first]) => {
            if (first !== undefined)
              toast.warning(`Benzer bir kayıt var: ${first.name}`, {
                description: "Aynı kişiyse iki kaydı birleştirin.",
                action: {
                  label: "Kaydı aç",
                  onClick: () =>
                    shellNavigate({ view: "customer", id: first.id }),
                },
              });
          },
          // The card is saved; only the hint is missing.
          () => undefined
        );
      }}
    />
  );
};

/** A card merged into another, as `party.duplicates.merged` answers it. */
type Merged = { readonly id: string; readonly name: string };

/** The message of the last merge: its "Geri al" goes once the merge is taken back, wherever from. */
let offered: number | null = null;

/** Takes a merge back: the card that went is there again with what was its own. */
const useUnmerge = (): ((merged: Merged) => Promise<void>) => {
  const { call } = useEngine();
  const takenBack = useTakenBack();
  return async ({ id, name }) => {
    await call("party.duplicates.unmerge", { merge: id });
    if (offered !== null) toast.dismiss(offered);
    offered = null;
    toast.success(`Birleştirme geri alındı; ${name} yeniden açıldı.`);
    takenBack();
  };
};

/**
 * Aynı kişiyi birleştir: the other card's account, vehicles and files come to this one and it
 * goes away, until the merge is taken back.
 */
const MergeDialog = ({
  keep,
  phone,
  onClose,
  onMerged,
}: {
  readonly keep: Named;
  readonly phone: string | null;
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [other, setOther] = useState<Named | null>(null);
  const save = useFormSave(["merge"]);
  const unmerge = useUnmerge();
  const found = useLoad(
    () =>
      call<readonly Duplicate[]>("party.duplicates.find", {
        name: keep.name,
        ...(phone === null ? {} : { phone }),
        exclude: keep.id,
      }),
    [keep.id]
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${keep.name} ile birleştir`}
      description={`Seçilen kaydın borcu, ödemeleri, araçları ve belgeleri bu ${lower("customer")} kaydına geçer; o kayıt kalkar. Yanlış kaydı seçtiyseniz, bu kayda yeni bir işlem yazılana kadar “Birleştirmeyi geri al” ile dönersiniz.`}
      submitLabel="Birleştir"
      isSubmitting={save.isSaving}
      isSubmitDisabled={other === null}
      submitDisabledReason="Birleştirilecek kaydı seçin."
      reads={[found]}
      error={save.error}
      onSubmit={async () => {
        if (other === null) return;
        let merged: Merged | null = null;
        const isDone = await save.run(async () => {
          const { version } = await call<{ version: number }>(
            "party.account:get",
            other.id
          );
          await call("party.duplicates.merge", {
            keep: keep.id,
            merge: other.id,
            version,
          });
          merged = await call<Merged | null>("party.duplicates.merged", {
            customer: keep.id,
          });
        });
        if (!isDone) return;
        const gone = merged as Merged | null;
        offered = toast.success(
          "İki kayıt birleştirildi.",
          gone === null
            ? undefined
            : {
                action: {
                  label: "Geri al",
                  onClick: () => void act(() => unmerge(gone)),
                },
              }
        );
        onMerged();
      }}
      size="standard"
      testId="merge-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DuplicateNotice
            title="Aynı kişi olabilecek kayıtlar"
            candidates={(found.data ?? []).map((row) => ({
              id: row.id,
              label: row.name,
              ...(row.phone === null ? {} : { detail: formatPhone(row.phone) }),
            }))}
            onOpen={(id) => {
              onClose();
              navigation.navigate({ view: "customer", id });
            }}
            onUse={(id) => {
              const row = found.data?.find((each) => each.id === id);
              if (row !== undefined) setOther({ id, name: row.name });
            }}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <CustomerField
            label="Birleştirilecek kayıt"
            value={other}
            onChange={setOther}
            exclude={keep.id}
            error={save.fieldError("merge")}
            isRequired
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { CustomerCard, Merged };
export { AddCustomer, customerBox, MergeDialog, NewCustomerDialog, useUnmerge };
