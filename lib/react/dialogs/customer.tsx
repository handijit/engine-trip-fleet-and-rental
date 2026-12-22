import { FORM_FIELDS } from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DuplicateNotice,
  useNavigation,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import {
  formatPhone,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useLanding, CustomerField, CustomerSelect } from "../kit";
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
  const { lower } = useEngine();
  const [isOpen, setOpen] = useState(false);
  return (
    // The dialog stands in the form's tree: its own submit is not the form's.
    <span onSubmit={(event) => event.stopPropagation()}>
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.SMALL}
        onClick={() => setOpen(true)}
      >
        {`Yeni ${lower("customer")}`}
      </WriteButton>
      {isOpen && (
        <ProgramRecordDialog
          record="customer"
          fields={FORM_FIELDS.customerNew}
          initial={{ kind: "person" }}
          title={`Yeni ${lower("customer")}`}
          onClose={() => setOpen(false)}
          onSaved={(row) => {
            setOpen(false);
            onAdded(row as unknown as CustomerCard);
          }}
        />
      )}
    </span>
  );
};

/** The box of a form's customer, with a new card beside it. */
const CustomerBox = ({
  control,
  known,
  label,
  onChange,
  value,
}: {
  readonly control: FieldChildProps;
  readonly known: Named | null;
  readonly label: string;
  readonly value: unknown;
  readonly onChange: (id: string | null) => void;
}): ReactElement => {
  const [chosen, setChosen] = useState<Named | null>(known);
  const pick = (customer: Named | null): void => {
    setChosen(customer);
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
  (known: Named | null = null): FieldRenderer =>
  ({ control, label, onChange, value }) => (
    <CustomerBox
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
  const navigation = useNavigation<Route>();
  const landing = useLanding();
  return (
    <ProgramRecordDialog
      record="customer"
      fields={FORM_FIELDS.customerNew}
      initial={{ kind }}
      title={`Yeni ${lower("customer")}`}
      onClose={onClose}
      onSaved={(row) => {
        const id = String(row.id);
        onClose();
        landing.navigate({ view: "customer", id });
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
                    navigation.navigate({ view: "customer", id: first.id }),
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

/**
 * Aynı kişiyi birleştir: the other card's account, vehicles and files come to this one and it
 * goes away; it cannot be taken apart again.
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
      description={`Seçilen kaydın borcu, ödemeleri, araçları ve belgeleri bu ${lower("customer")} kaydına geçer; o kayıt kalkar. Geri alınamaz.`}
      submitLabel="Birleştir"
      isSubmitting={save.isSaving}
      isSubmitDisabled={other === null}
      submitDisabledReason="Birleştirilecek kaydı seçin."
      error={save.error}
      onSubmit={async () => {
        if (other === null) return;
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
        });
        if (!isDone) return;
        toast.success("İki kayıt birleştirildi.");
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
            onOpen={(id) => navigation.navigate({ view: "customer", id })}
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

export type { CustomerCard };
export { AddCustomer, customerBox, MergeDialog, NewCustomerDialog };
