import {
  DebtorsTable,
  formatBalance,
  ListPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { DebtorRow } from "@handijitcom/app-kit/react";
import {
  loadTiles,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { CUSTOMER_KINDS } from "@handijitcom/engine-trip-fleet-and-rental";
import { DataTable, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { NewCustomerDialog } from "../dialogs/customer";
import { countText, dayText, labelIn, LIST_LIMIT } from "../kit";
import type { Page } from "../kit";
import type { CustomersTab, Route } from "../routes";

/** A customer as the program lists it (`party.account:list`). */
type CustomerRow = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly balance: number | null;
  readonly last_movement: string | null;
  readonly risky: boolean;
};
type Debtor = Omit<DebtorRow, "account"> & { readonly customer: string };

const FILTERS: Readonly<
  Record<Exclude<CustomersTab, "debtors">, Readonly<Record<string, unknown>>>
> = {
  person: { kind: ["person"] },
  company: { kind: ["company"] },
  risky: { risky: true },
  all: {},
};
const LABELS: Readonly<Record<CustomersTab, string>> = {
  person: "Bireysel",
  company: "Kurumsal",
  debtors: "Borçlular",
  risky: "Riskli",
  all: "Tümü",
};
const TABS = Object.keys(LABELS) as CustomersTab[];

/** Müşteriler: the customers, who owes, whom to be careful with. */
const CustomersPage = ({
  tab = "person",
}: {
  readonly tab?: CustomersTab;
}): ReactElement => {
  const { call, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const isDebtors = tab === "debtors";
  const counts = useLoad(async () => {
    const count = (filters: object) => async (): Promise<number> =>
      (await call<Page<unknown>>("party.account:list", { filters, limit: 1 }))
        .total;
    return loadTiles({
      person: count(FILTERS.person),
      company: count(FILTERS.company),
      risky: count(FILTERS.risky),
      all: count(FILTERS.all),
      debtors: async () =>
        (await call<Page<unknown>>("party.account.debtors", { limit: 1 }))
          .total,
    });
  }, []);
  const customers = useLoad(
    async () =>
      isDebtors
        ? null
        : call<Page<CustomerRow>>("party.account:list", {
            ...(search === "" ? {} : { search }),
            filters: FILTERS[tab],
            limit: LIST_LIMIT,
          }),
    [tab, search]
  );
  const debtors = useLoad(
    async () =>
      isDebtors
        ? call<Page<Debtor>>("party.account.debtors", {
            search,
            limit: LIST_LIMIT,
          })
        : null,
    [tab, search]
  );
  const current: {
    data: Page<unknown> | null;
    isLoading: boolean;
    error: string | null;
    reload: () => void;
  } = isDebtors ? debtors : customers;
  const add = {
    label: `Yeni ${lower("customer")}`,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("customer.plural")}
        primaryAction={add}
        tabs={{
          items: TABS.map((id) => ({
            id,
            label: LABELS[id],
            count: counts.data?.[id] ?? null,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "customers", tab: id as CustomersTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, telefon ya da vergi no",
        }}
        footer={{ count: countText(current.data, lower("customer")) }}
        isLoading={current.data === null && current.error === null}
        error={current.error}
        onRetry={current.reload}
        isEmpty={current.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          isDebtors
            ? {
                title: `Borçlu ${lower("customer")} yok.`,
                description:
                  "Borcu olanlar burada, en eski borç önde listelenir.",
              }
            : tab === "risky"
              ? {
                  title: `Riskli ${lower("customer")} yok.`,
                  description: `Dikkat edilecek ${term("customer.acc")} kendi sayfasında riskli işaretleyin.`,
                }
              : {
                  title: `Henüz ${lower("customer")} yok.`,
                  description:
                    "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                  action: add,
                }
        }
        testId="customers"
      >
        {isDebtors ? (
          <DebtorsTable
            rows={(debtors.data?.rows ?? []).map((row) => ({
              ...row,
              account: row.customer,
            }))}
            onOpen={(id) =>
              navigation.navigate({ view: "customer", id, tab: "account" })
            }
          />
        ) : (
          <DataTable<CustomerRow>
            label={term("customer.plural")}
            rows={customers.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={(row) =>
              navigation.navigate({ view: "customer", id: row.id })
            }
            columns={[
              {
                key: "name",
                label: "Ad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "kind",
                label: "Tür",
                render: (row) => labelIn(CUSTOMER_KINDS, row.kind) ?? "–",
              },
              {
                key: "phone",
                label: "Telefon",
                render: (row) =>
                  row.phone === null ? "–" : formatPhone(row.phone),
              },
              {
                key: "last",
                label: "Son hareket",
                render: (row) => dayText(row.last_movement) ?? "–",
              },
              {
                key: "status",
                label: "Durum",
                render: (row) =>
                  row.risky ? (
                    <StatusBadge tone="danger">Riskli</StatusBadge>
                  ) : (
                    "–"
                  ),
              },
              {
                key: "balance",
                label: "Hesap",
                isNumeric: true,
                render: (row) => formatBalance(row.balance ?? 0),
              },
            ]}
          />
        )}
      </ListPage>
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
