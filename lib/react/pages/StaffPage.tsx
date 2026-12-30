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

import { dayText, useAskedWindow } from "../kit";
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
  {
    key: "active",
    label: "Durum",
    render: (row) => (
      <StatusBadge tone={row.active ? "success" : "neutral"}>
        {row.active ? "Çalışıyor" : "Ayrıldı"}
      </StatusBadge>
    ),
  },
];
const TABS = [
  { id: "active", label: "Çalışan", filters: { active: true } },
  { id: "left", label: "Ayrılan", filters: { active: false } },
  { id: "all", label: "Tümü", filters: {} },
] as const;

/** Personel: who works here; a sale names who made it. */
const StaffPage = ({ tab }: { readonly tab?: StaffTab }): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useAskedWindow("isAdding");
  const [opened, setOpened] = useState<Employee | null>(null);
  const close = (): void => {
    setOpened(null);
    setAdding(false);
  };
  const [round, setRound] = useState(0);
  const add = { label: "Yeni personel", onClick: () => setAdding(true) };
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
            columns: COLUMNS,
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
      {(isAdding || opened !== null) && (
        <ProgramRecordDialog
          record="employee"
          row={opened}
          fields={FORM_FIELDS.staff}
          title={opened?.name ?? "Yeni personel"}
          onClose={close}
          onSaved={() => {
            toast.success("Personel kaydedildi.");
            close();
            setRound(round + 1);
          }}
        />
      )}
    </>
  );
};

export { StaffPage };
