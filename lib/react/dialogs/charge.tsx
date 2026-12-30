import { formatDay } from "@handijitcom/app-kit";
import {
  ChargeDialog,
  useAcceptQuestion,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import type { Charge } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { FormGrid, formatMoney, toast, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, Fact } from "../kit";

/** Borç yaz: what a customer owes, by hand. */
const NewCharge = ({
  customer,
  name,
  onClose,
  onDone,
}: {
  readonly customer: string;
  readonly name: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <ChargeDialog
      party={name}
      onClose={onClose}
      onSave={async (charge) => {
        await call("party.charge", { customer, ...charge });
        toast.success(`${formatMoney(charge.amount as never)} borç yazıldı.`);
        onDone();
      }}
    />
  );
};

/** A debt written by hand, opened from the statement: its facts, to be corrected or deleted. */
const HandDebt = ({
  charge: id,
  name,
  onClose,
  onDone,
}: {
  readonly charge: string;
  readonly name: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAcceptQuestion();
  const [isCorrected, setCorrected] = useState(false);
  const load = useLoad(
    () => call<Charge>("party.charge.get", { charge: id }),
    [id]
  );
  const charge = load.data;
  if (isCorrected && charge !== null)
    return (
      <ChargeDialog
        party={name}
        value={charge}
        onClose={onClose}
        onSave={async (next) => {
          const was = await ask((yes) =>
            call<Charge>("party.charge.change", { charge: id, ...next, ...yes })
          );
          // Gone back to correct it: nothing was written, the dialog stays.
          if (was === null) return;
          toast.success("Borç düzeltildi.");
          onDone();
        }}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Borç · ${name}`}
      cancelLabel="Kapat"
      submitLabel="Düzelt"
      isSubmitDisabled={charge === null}
      onSubmit={() => setCorrected(true)}
      reads={[load]}
      footerNote={
        <WriteButton
          type="button"
          variant={UIVariant.DANGER}
          onClick={() =>
            act(async () => {
              const was = await ask((yes) =>
                call<Charge & { readonly customer: string }>(
                  "party.charge.reverse",
                  { charge: id, ...yes }
                )
              );
              if (was === null) return;
              toast.success("Borç silindi.", {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    void act(async () => {
                      await call("party.charge", { charge: id, ...was });
                      toast.success("Geri alındı.");
                      onDone();
                    }),
                },
              });
              onDone();
            })
          }
        >
          Sil
        </WriteButton>
      }
      size="compact"
      testId="hand-debt"
    >
      <FormGrid>
        <Fact label="Tutar" span={6}>
          {charge === null ? null : formatMoney(charge.amount as never)}
        </Fact>
        <Fact label="Tarih" span={6}>
          {charge === null ? null : formatDay(charge.date)}
        </Fact>
        <Fact label="Açıklama" span={12}>
          {charge?.description || null}
        </Fact>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { HandDebt, NewCharge };
