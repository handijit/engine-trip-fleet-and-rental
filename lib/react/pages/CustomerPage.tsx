import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  AccountState,
  ContentCard,
  RecordPage,
  StatementTable,
  TableCard,
  useAccountStatus,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { StatementRange, StatementRow } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  CUSTOMER_KINDS,
  ID_KINDS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DataTable,
  formatPhone,
  FormGrid,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { MergeDialog } from "../dialogs/customer";
import { ReasonDialog } from "../dialogs/reason";
import { act, dayText, Fact, labelIn } from "../kit";
import type { Named } from "../kit";
import { FilesTab } from "../parts/files";
import type { Route } from "../routes";

type Customer = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly address: string | null;
  readonly district: string | null;
  readonly city: string | null;
  readonly risky: boolean;
  readonly risk_reason: string | null;
  readonly id_kind: string | null;
  readonly id_no: string | null;
  readonly passport_country: string | null;
  readonly licence_no: string | null;
  readonly licence_class: string | null;
  readonly licence_issued_on: string | null;
  readonly licence_valid_until: string | null;
};
type Debt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  readonly open: number;
  readonly dueOn: string | null;
  readonly isOverdue: boolean;
};
/** `party.account.state`. */
type Account = {
  readonly balance: number;
  readonly dueDate: string | null;
  readonly debts: readonly Debt[];
};
type StatementLine = Omit<StatementRow, "document"> & {
  readonly label: string;
};

const CARD_FIELDS = [
  "kind",
  "name",
  "phone",
  "email",
  "birth_date",
  "tax_number",
  "tax_office",
  "address",
  "district",
  "city",
  "note",
] as const;
const DRIVER_FIELDS = [
  "id_kind",
  "id_no",
  "passport_country",
  "licence_no",
  "licence_class",
  "licence_issued_on",
  "licence_valid_until",
] as const;

/** The statement's first range: from the first day of last month up to today. */
const firstRange = (): StatementRange => {
  const today = todayIso();
  const [year, month] = today.split("-").map(Number) as [number, number];
  return {
    from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10),
    to: today,
  };
};

type Dialog = "edit" | "driver" | "merge" | "risky" | "remove";

/** Müşteri: the card, the driver's papers and the account. */
const CustomerPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // What the tabs read again after an act.
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [customer, account] = await Promise.all([
      call<Customer>("party.account:get", id),
      call<Account>("party.account.state", { customer: id }),
    ]);
    return { customer, account };
  }, [id, round]);
  const customer = load.data?.customer ?? null;
  const balance = {
    balance: load.data?.account.balance ?? 0,
    dueDate: load.data?.account.dueDate ?? null,
    today: todayIso(),
  };
  const status = useAccountStatus(balance);
  const named: Named = { id, name: customer?.name ?? "" };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const edit = {
    label: "Düzenle",
    isWrite: true,
    onClick: () => setDialog("edit"),
  };
  return (
    <>
      <RecordPage
        title={customer?.name ?? term("customer")}
        {...(customer === null
          ? {}
          : {
              status: customer.risky
                ? { label: "Riskli", tone: "danger" as const }
                : status,
              meta: [
                labelIn(CUSTOMER_KINDS, customer.kind),
                customer.phone === null ? null : formatPhone(customer.phone),
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("customer.plural"),
          onClick: () => navigation.navigate({ view: "customers" }),
        }}
        nextStep={edit}
        actions={[
          {
            id: "driver",
            label: "Kimlik ve ehliyet",
            isWrite: true,
            onSelect: () => setDialog("driver"),
          },
          customer?.risky === true
            ? {
                id: "risk",
                label: "Risk işaretini kaldır",
                isWrite: true,
                onSelect: () =>
                  void act(async () => {
                    await call("party.risk.flag", {
                      customer: id,
                      risky: false,
                    });
                    toast.success("Risk işareti kaldırıldı.");
                    changed();
                  }),
              }
            : {
                id: "risk",
                label: "Riskli işaretle",
                isWrite: true,
                onSelect: () => setDialog("risky"),
              },
          {
            id: "merge",
            label: "Aynı kişiyi birleştir",
            isWrite: true,
            onSelect: () => setDialog("merge"),
          },
          {
            id: "remove",
            label: "Sil",
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "customer", id, tab: next })
        }
        isLoading={load.isLoading && customer === null}
        error={load.error}
        onRetry={load.reload}
        testId="customer"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              customer === null ? null : (
                <SummaryTab
                  customer={customer}
                  balance={balance}
                  onDriver={() => setDialog("driver")}
                />
              ),
          },
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content: (
              <AccountTab
                key={round}
                customer={id}
                debts={load.data?.account.debts ?? []}
              />
            ),
          },
          ...(has("attachments")
            ? [
                {
                  id: "files",
                  label: "Belgeler",
                  content: <FilesTab type="party.account" id={id} />,
                },
              ]
            : []),
        ]}
      />
      {customer === null || dialog === null ? null : dialog === "edit" ||
        dialog === "driver" ? (
        <ProgramRecordDialog
          record="customer"
          row={customer}
          fields={dialog === "edit" ? CARD_FIELDS : DRIVER_FIELDS}
          title={
            dialog === "edit"
              ? customer.name
              : `Kimlik ve ehliyet · ${customer.name}`
          }
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "merge" ? (
        <MergeDialog
          keep={named}
          phone={customer.phone}
          onClose={close}
          onMerged={changed}
        />
      ) : dialog === "risky" ? (
        <ReasonDialog
          title={`Riskli işaretle · ${customer.name}`}
          description="Seçildiği yerde kırmızı uyarı görünür; işi durdurmaz."
          submitLabel="Riskli işaretle"
          onClose={close}
          onSubmit={async (reason) => {
            await call("party.risk.flag", {
              customer: id,
              risky: true,
              reason,
            });
            toast.success(`${customer.name} riskli işaretlendi.`);
            changed();
          }}
        />
      ) : (
        <AskFirst
          title={`${customer.name} silinsin mi?`}
          description="Listeden kalkar; hesap hareketleri kayıtlarda durur."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            const gone = await call<{ version: number }>(
              "party.account:remove",
              { id, version: customer.version }
            );
            navigation.navigate({ view: "customers" });
            toast.success(`${customer.name} silindi.`, {
              action: {
                label: "Geri al",
                onClick: () =>
                  void act(async () => {
                    await call("party.account:restore", {
                      id,
                      version: gone.version,
                    });
                    navigation.navigate({ view: "customer", id });
                  }),
              },
            });
          }}
        />
      )}
    </>
  );
};

/** Özet: the risk, what is owed, the card and what a driver shows. */
const SummaryTab = ({
  customer,
  balance,
  onDriver,
}: {
  readonly customer: Customer;
  readonly balance: Parameters<typeof AccountState>[0]["balance"];
  readonly onDriver: () => void;
}): ReactElement => {
  const isExpired =
    customer.licence_valid_until !== null &&
    customer.licence_valid_until < todayIso();
  return (
    <>
      {customer.risky && (
        <Alert tone="danger" title="Riskli">
          {customer.risk_reason}
        </Alert>
      )}
      <ContentCard title="Hesap" testId="customer-balance">
        <AccountState balance={balance} />
      </ContentCard>
      <ContentCard title="Bilgiler">
        <FormGrid>
          <Fact label="Telefon">
            {customer.phone === null ? null : formatPhone(customer.phone)}
          </Fact>
          <Fact label="E-posta">{customer.email}</Fact>
          <Fact label="Vergi ya da T.C. kimlik no">{customer.tax_number}</Fact>
          <Fact label="Vergi dairesi">{customer.tax_office}</Fact>
          <Fact label="Adres" span={6}>
            {[customer.address, customer.district, customer.city]
              .filter(Boolean)
              .join(", ") || null}
          </Fact>
        </FormGrid>
      </ContentCard>
      <ContentCard
        title="Kimlik ve ehliyet"
        actions={
          <WriteButton
            variant={UIVariant.SECONDARY}
            size={UISize.XSMALL}
            onClick={onDriver}
          >
            Kimlik ve ehliyeti düzenle
          </WriteButton>
        }
        testId="customer-licence"
      >
        <FormGrid>
          <Fact label="Kimlik">
            {customer.id_no === null
              ? null
              : [
                  labelIn(ID_KINDS, customer.id_kind),
                  customer.id_no,
                  customer.passport_country,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </Fact>
          <Fact label="Ehliyet no">{customer.licence_no}</Fact>
          <Fact label="Ehliyet sınıfı">{customer.licence_class}</Fact>
          <Fact label="Veriliş tarihi">
            {dayText(customer.licence_issued_on)}
          </Fact>
          <Fact label="Geçerlilik tarihi">
            {isExpired ? (
              <StatusBadge tone="danger">
                {`${formatDay(customer.licence_valid_until)} · süresi doldu`}
              </StatusBadge>
            ) : (
              dayText(customer.licence_valid_until)
            )}
          </Fact>
        </FormGrid>
      </ContentCard>
    </>
  );
};

/** Hesap: the open debts, and every movement in a range with its document. */
const AccountTab = ({
  customer,
  debts,
}: {
  readonly customer: string;
  readonly debts: readonly Debt[];
}): ReactElement => {
  const { call, print, excel } = useEngine();
  const [range, setRange] = useState<StatementRange>(firstRange);
  const statement = useLoad(
    () =>
      call<{ rows: readonly StatementLine[] }>("party.account.statement", {
        customer,
        ...range,
      }),
    [customer, range.from, range.to]
  );
  const item = {
    output: "account-statement",
    record: customer,
    params: { from: range.from, to: range.to },
  };
  return (
    <>
      {debts.length > 0 && (
        <TableCard title="Açık borçlar">
          <DataTable<Debt>
            label="Açık borçlar"
            rows={debts}
            getRowKey={(row) => row.movement}
            columns={[
              {
                key: "label",
                label: "Belge",
                isAlwaysVisible: true,
                render: (row) => row.label,
              },
              {
                key: "date",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                key: "due",
                label: "Ödeme tarihi",
                render: (row) =>
                  row.isOverdue ? (
                    <StatusBadge tone="danger">
                      {formatDay(row.dueOn)}
                    </StatusBadge>
                  ) : (
                    (dayText(row.dueOn) ?? "–")
                  ),
              },
              {
                key: "open",
                label: "Kalan",
                isMoney: true,
                render: (row) => formatMoney(row.open as never),
              },
            ]}
          />
        </TableCard>
      )}
      <StatementTable
        rows={(statement.data?.rows ?? []).map((line) => ({
          ...line,
          document: { label: line.label },
        }))}
        range={range}
        onRangeChange={setRange}
        onPrint={() => void print(item)}
        onExport={() => void excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
    </>
  );
};

export { CustomerPage };
