import {
  DebtorsTable,
  formatBalance,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { DebtorRow } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  BAR_FILTERS,
  CUSTOMER_KINDS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { ReactElement } from "react";

import { NewCustomerDialog } from "../dialogs/customer";
import { dayText, labelIn, phoneText, useAskedWindow } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { ListTab } from "../parts/list";
import type { CustomersTab, Route } from "../routes";

/** A customer as the program lists it (`party.account:list`). */
type CustomerRow = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly balance: number | null;
  readonly last_movement: string | null;
  readonly last_vehicle: string | null;
  readonly risky: boolean;
};
/** A row of `party.account.debtors`. */
type Debtor = Omit<DebtorRow, "account"> & {
  readonly id: string;
  readonly customer: string;
};

const COLUMNS: readonly DataTableColumn<CustomerRow>[] = [
  {
    key: "name",
    isWrapped: true,
    label: "Ad",
    isAlwaysVisible: true,
    render: (row) => row.name,
  },
  {
    key: "last_vehicle",
    isWrapped: true,
    label: "Son aracı",
    render: (row) => row.last_vehicle ?? "–",
  },
  {
    key: "balance",
    label: "Hesap",
    isNumeric: true,
    render: (row) =>
      (row.balance ?? 0) === 0 ? "–" : formatBalance(row.balance as number),
  },
  {
    key: "risky",
    label: "Durum",
    // Its reason is asked with it.
    readOnly: "page",
    render: (row) =>
      row.risky ? <StatusBadge tone="danger">Riskli</StatusBadge> : "–",
  },
  {
    key: "phone",
    label: "Telefon",
    render: (row) => phoneText(row.phone) ?? "–",
  },
  {
    key: "last_movement",
    label: "Son hareket",
    render: (row) => dayText(row.last_movement) ?? "–",
  },
  {
    key: "kind",
    label: "Tür",
    render: (row) => labelIn(CUSTOMER_KINDS, row.kind) ?? "–",
  },
];

type Kind = {
  readonly id: CustomersTab;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly text: string;
};
/** What a tab opens and offers when it is not a list of people to add to. */
const NOT_ADDED_TO: readonly CustomersTab[] = ["risky", "creditors"];
const RENTAL: readonly Kind[] = [
  {
    id: "person",
    label: "Bireysel",
    filters: { kind: ["person"] },
    text: "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
  },
  {
    id: "company",
    label: "Kurumsal",
    filters: { kind: ["company"] },
    text: "Araç kiralayan şirketler burada durur.",
  },
];
const GALLERY: readonly Kind[] = [
  {
    id: "buyers",
    label: "Alıcılar",
    filters: { buyer: true },
    text: "Satış açılan müşteri burada görünür.",
  },
  {
    id: "sellers",
    label: "Satıcılar",
    filters: { seller: true },
    text: "Size araç satan ya da değerlendirten müşteri burada görünür.",
  },
  {
    id: "partners",
    label: "Ortaklar ve araç sahipleri",
    filters: { kind: ["partner", "owner"] },
    text: "Araca ortak olanlar ve aracını size bırakanlar burada durur.",
  },
];

/** Müşteriler: the customers, who owes, whom to be careful with. */
const CustomersPage = ({
  tab,
}: {
  readonly tab?: CustomersTab;
}): ReactElement => {
  const { has, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useAskedWindow("isAdding");
  // A gallery's tabs fill the window in a large text: this one is added when the bar opens it, and
  // stays then, or the others would move under the pointer.
  const [hasCreditors, setHasCreditors] = useState(!has("deals"));
  if (tab === "creditors" && !hasCreditors) setHasCreditors(true);
  const add = {
    label: `Yeni ${lower("customer")}`,
    onClick: () => setAdding(true),
  };
  const people = ({ id, label, filters, text }: Kind): ListTab =>
    listTab<CustomerRow>({
      id,
      label,
      channel: "party.account",
      filters,
      noun: lower("customer"),
      placeholder: "Ad, telefon ya da vergi no",
      columns: COLUMNS,
      ...(id === "creditors"
        ? { sort: { field: "balance", direction: "asc" } as const }
        : {}),
      onOpen: (row) =>
        navigation.navigate({
          view: "customer",
          id: row.id,
          ...(id === "creditors" ? { tab: "account" } : {}),
        }),
      empty: {
        title:
          id === "creditors"
            ? "Kimseye borcunuz yok."
            : id === "risky"
              ? `Riskli ${lower("customer")} yok.`
              : id === "all"
                ? `Henüz ${lower("customer")} yok.`
                : `Bu sekmede ${lower("customer")} yok.`,
        description: text,
        ...(NOT_ADDED_TO.includes(id) ? {} : { action: add }),
      },
    });
  return (
    <>
      <TabbedList
        title={term("customer.plural")}
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "customers", tab: id as CustomersTab })
        }
        primaryAction={add}
        tabs={[
          ...(has("rental") ? RENTAL : []).map(people),
          ...(has("deals") ? GALLERY : []).map(people),
          listTab<Debtor>({
            id: "debtors",
            label: "Borçlular",
            channel: "party.account.debtors",
            idOf: ({ customer }) => customer,
            noun: lower("customer"),
            placeholder: "Ad, telefon ya da vergi no",
            columns: [],
            body: (rows) => (
              <DebtorsTable
                rows={rows.map((row) => ({ ...row, account: row.customer }))}
                onOpen={(id) =>
                  navigation.navigate({ view: "customer", id, tab: "account" })
                }
              />
            ),
            empty: {
              title: `Borçlu ${lower("customer")} yok.`,
              description:
                "Borcu olanlar burada, en eski borç önde listelenir.",
            },
          }),
          ...(hasCreditors
            ? [
                people({
                  id: "creditors",
                  label: "Borcumuz olanlar",
                  filters: BAR_FILTERS.creditors,
                  text: "Ödeyeceğiniz ya da geri vereceğiniz para olanlar burada, en yüksek tutar önde listelenir.",
                }),
              ]
            : []),
          ...(has("rental")
            ? [
                people({
                  id: "risky",
                  label: "Riskli",
                  filters: { risky: true },
                  text: `Dikkat edilecek ${term("customer.acc")} kendi sayfasında riskli işaretleyin.`,
                }),
              ]
            : []),
          people({
            id: "all",
            label: "Tümü",
            filters: {},
            text: "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
          }),
        ]}
        testId="customers"
      />
      {isAdding && (
        <NewCustomerDialog
          kind={tab === "company" ? "company" : "person"}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
};

export { CustomersPage };
