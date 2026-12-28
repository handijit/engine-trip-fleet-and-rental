import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { Select, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { act, LIST_LIMIT } from "../kit";
import type { Named, Page } from "../kit";
import type { FieldRenderer } from "../parts/fields";

/** The vehicle's class: chosen, or written on the spot; an empty program offers its ready ones. */
const ClassBox = ({
  control,
  label,
  onChange,
  value,
}: {
  readonly control: FieldChildProps;
  readonly label: string;
  readonly value: unknown;
  readonly onChange: (id: string) => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const [isAdding, setAdding] = useState(false);
  const [round, setRound] = useState(0);
  const reload = (): void => setRound((each) => each + 1);
  const classes = useLoad(
    () =>
      call<Page<Named>>("rates.vehicle-class:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
    [round]
  );
  const rows = classes.data?.rows ?? [];
  return (
    <span
      className="trip-picker"
      // Its submit is not the form's, in whose tree it stands for React.
      onSubmit={(event) => event.stopPropagation()}
    >
      <Select<string>
        {...control}
        label={label}
        options={rows.map(({ id, name }) => ({ value: id, label: name }))}
        value={rows.some(({ id }) => id === value) ? (value as string) : null}
        onChange={onChange}
        placeholder={rows.length === 0 ? "Henüz sınıf yok" : "Seçin"}
        isDisabled={rows.length === 0}
      />
      {classes.data?.total === 0 && (
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          size={UISize.SMALL}
          onClick={() =>
            act(async () => {
              await call("rates.setup");
              toast.success("Ekonomi, Orta, Üst, SUV ve Ticari eklendi.");
              reload();
            })
          }
        >
          Hazır sınıfları ekle
        </WriteButton>
      )}
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.SMALL}
        onClick={() => setAdding(true)}
      >
        {`Yeni ${lower("vehicleClass")}`}
      </WriteButton>
      {/* On the page itself: the browser stops the submit of a form that stands in another form. */}
      {isAdding &&
        createPortal(
          <ProgramRecordDialog
            record="vehicle_class"
            title={`Yeni ${lower("vehicleClass")}`}
            onClose={() => setAdding(false)}
            onSaved={(row) => {
              setAdding(false);
              reload();
              onChange(row.id);
            }}
          />,
          document.body
        )}
    </span>
  );
};
const classBox: FieldRenderer = ({ control, label, onChange, value }) => (
  <ClassBox control={control} label={label} value={value} onChange={onChange} />
);

export { classBox };
