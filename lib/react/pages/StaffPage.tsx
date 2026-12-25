import { useNavigation } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { FORM_FIELDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { formatPhone, StatusBadge, toast } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { dayText } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { Route, StaffTab } from "../routes";

type Employee = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly name: string;
  readonly title: string | null;
  readonly phone: string | null;
  readonly hired_on: string | null;
  readonly active: boolean;
};

const COLUMNS: readonly DataTableColumn<Employee>[] = [
  {
    key: "name",
    label: "Ad",
    isAlwaysVisible: true,
    render: (row) => row.name,
  },
  { key: "title", label: "Görev", render: (row) => row.title ?? "–" },
  {
    key: "phone",
    label: "Telefon",
    render: (row) => (row.phone === null ? "–" : formatPhone(row.phone)),
  },
  {
    key: "hired_on",
    label: "İşe giriş",
    render: (row) => dayText(row.hired_on) ?? "–",
  },
];
/** Whether they work here: said where both are listed; the other tabs hold one kind alone. */
const STATE: DataTableColumn<Employee> = {
  key: "active",
  label: "Durum",
  render: (row) => (
    <StatusBadge tone={row.active ? "success" : "neutral"}>
      {row.active ? "Çalışıyor" : "Ayrıldı"}
    </StatusBadge>
  ),
};
const TABS = [
  { id: "active", label: "Çalışan", filters: { active: true } },
  { id: "left", label: "Ayrılan", filters: { active: false } },
  { id: "all", label: "Tümü", filters: {} },
] as const;

/** Personel: who works here; a sale names who made it. */
const StaffPage = ({
  tab,
  isAdding = false,
}: {
  readonly tab?: StaffTab;
  readonly isAdding?: boolean;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  // Null: closed; a row: its card; "new": an empty one.
  const [opened, setOpened] = useState<Employee | "new" | null>(
    isAdding ? "new" : null
  );
  const [round, setRound] = useState(0);
  const add = { label: "Yeni personel", onClick: () => setOpened("new") };
  return (
    <>
      <TabbedList
        title={term("staff.plural")}
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "staff", tab: id as StaffTab })
        }
        primaryAction={add}
        tabs={TABS.map(({ id, label, filters }) =>
          listTab<Employee>({
            id,
            label,
            channel: "staff.employee",
            filters,
            noun: "personel",
            placeholder: "Ad, görev ya da telefon",
            columns: id === "all" ? [...COLUMNS, STATE] : COLUMNS,
            onOpen: setOpened,
            hint: "Satıra tıklayınca bilgileri açılır",
            empty:
              id === "left"
                ? {
                    title: "Ayrılan personel yok.",
                    description:
                      "Kartında Kullanımda işaretini kaldırdığınız kişi burada görünür.",
                  }
                : {
                    title: "Henüz personel yok.",
                    description:
                      "Satış danışmanlarını ekleyin; satış kimin yaptığını yazar, raporda danışmana göre ayrılır.",
                    action: add,
                  },
          })
        )}
        testId="staff"
      />
      {opened !== null && (
        <ProgramRecordDialog
          record="employee"
          row={opened === "new" ? null : opened}
          fields={FORM_FIELDS.staff}
          title={opened === "new" ? "Yeni personel" : opened.name}
          onClose={() => setOpened(null)}
          onSaved={() => {
            toast.success("Personel kaydedildi.");
            setOpened(null);
            setRound(round + 1);
          }}
        />
      )}
    </>
  );
};

export { StaffPage };
