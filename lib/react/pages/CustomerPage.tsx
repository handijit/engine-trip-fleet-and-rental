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
  PhoneWithMessage,
  ProgramRecordDialog,
  useEngine,
  useLoad,
  ReasonDialog,
} from "@handijitcom/app-kit/program-react";
import {
  FORM_FIELDS,
  CUSTOMER_KINDS,
  ID_KINDS,
  SUPPLIER_KINDS,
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

import { CollectFor, PayDialog } from "../dialogs/collect";
import { AskFirst } from "../dialogs/confirm";
import { MergeDialog, useUnmerge } from "../dialogs/customer";
import type { Merged } from "../dialogs/customer";
import { Message } from "../dialogs/message";
import type { Deal } from "../gallery/deal";
import { NewDealDialog } from "../gallery/deal-dialogs";
import { dealColumns, isDealClosed } from "../gallery/deals";
import {
  isWantedClosed,
  wantedColumns,
  WantedDialog,
  WantedPanel,
} from "../gallery/wanted";
import type { Wanted } from "../gallery/wanted";
import { useLanding, act, dayText, Fact, labelIn } from "../kit";
import type { Named } from "../kit";
import { FilesTab } from "../parts/files";
import { useAsked } from "../parts/reads";
import { Related } from "../parts/related";
import { contractColumns } from "../rental/list";
import type { ContractRow } from "../rental/list";
import type { Route } from "../routes";
import { readOnlyAs } from "../parts/record-table";

type Customer = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly e_invoice: boolean | null;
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

/** The statement opens with every movement; the user narrows it by a day, an empty box is no bound. */
const EVERY_DAY: StatementRange = { from: "", to: "" };
const boundsOf = ({ from, to }: StatementRange) => ({
  ...(from === "" ? {} : { from }),
  ...(to === "" ? {} : { to }),
});

type Dialog =
  | "collect"
  | "deal"
  | "driver"
  | "edit"
  | "merge"
  | "message"
  | "pay"
  | "remove"
  | "risky"
  | "unmerge"
  | "wanted";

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
  const land = useLanding();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [wanted, setWanted] = useState<Wanted | null>(null);
  // What the tabs read again after an act.
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [customer, account, merged] = await Promise.all([
      call<Customer>("party.account:get", id),
      call<Account>("party.account.state", { customer: id }),
      call<Merged | null>("party.duplicates.merged", { customer: id }),
    ]);
    return { customer, account, merged };
  }, [id, round]);
  const customer = load.data?.customer ?? null;
  const merged = load.data?.merged ?? null;
  const shown = useAsked(dialog, load.isLoading);
  const unmerge = useUnmerge();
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
  const debt = Math.max(0, balance.balance);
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
        nextStep={{
          label: "Tahsil et",
          isWrite: true,
          onClick: () => setDialog("collect"),
        }}
        actions={[
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog("edit"),
          },
          {
            id: "pay",
            label: "Ödeme yap",
            isWrite: true,
            onSelect: () => setDialog("pay"),
          },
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
                  act(async () => {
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
          ...(merged === null
            ? []
            : [
                {
                  id: "unmerge",
                  label: "Birleştirmeyi geri al",
                  isWrite: true,
                  onSelect: () => setDialog("unmerge"),
                },
              ]),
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
                  onEdit={() => setDialog("edit")}
                  onWrite={() => setDialog("message")}
                />
              ),
          },
          ...(has("rental")
            ? [
                {
                  id: "rentals",
                  label: term("contract.plural"),
                  frame: "cards" as const,
                  content: (
                    <Related<ContractRow>
                      title={term("contract.plural")}
                      channel="rental.contract"
                      filters={{ customer: [id] }}
                      columns={contractColumns("customer")}
                      noun="kiralama"
                      empty="Henüz kiralaması yok."
                      onOpen={(row) =>
                        navigation.navigate({ view: "rental", id: row.id })
                      }
                    />
                  ),
                },
              ]
            : []),
          ...(has("wanted")
            ? [
                {
                  id: "wanted",
                  label: term("wanted.plural"),
                  frame: "cards" as const,
                  content: (
                    <Related<Wanted>
                      title={term("wanted.plural")}
                      channel="wanted.wanted"
                      filters={{ customer: [id] }}
                      columns={wantedColumns(true)}
                      isClosed={isWantedClosed}
                      noun="arayış"
                      empty="Aradığı araç yazılmadı."
                      add={{
                        label: "Yeni arayış",
                        onClick: () => setDialog("wanted"),
                      }}
                      round={round}
                      onOpen={setWanted}
                    />
                  ),
                },
              ]
            : []),
          ...(has("deals")
            ? [
                {
                  id: "deals",
                  label: term("deal.plural"),
                  frame: "cards" as const,
                  content: (
                    <Related<Deal>
                      title={term("deal.plural")}
                      channel="deals.deal"
                      filters={{ buyer: [id] }}
                      columns={dealColumns("buyer")}
                      isClosed={isDealClosed}
                      noun="satış"
                      empty="Henüz araç satmadınız."
                      add={{
                        label: "Satış aç",
                        onClick: () => setDialog("deal"),
                      }}
                      onOpen={(row) =>
                        navigation.navigate({ view: "deal", id: row.id })
                      }
                    />
                  ),
                },
              ]
            : []),
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content: (
              <AccountTab
                key={round}
                customer={id}
                isSupplier={SUPPLIER_KINDS.includes(customer?.kind ?? "")}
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
      {wanted !== null && (
        <WantedPanel
          row={wanted}
          onClose={() => setWanted(null)}
          onChanged={() => {
            setWanted(null);
            changed();
          }}
        />
      )}
      {customer === null || shown === null ? null : shown === "edit" ||
        shown === "driver" ? (
        <ProgramRecordDialog
          record="customer"
          row={customer}
          fields={
            shown === "edit"
              ? // Only a rental's invoice is an e-document.
                FORM_FIELDS.customerCard.filter(
                  (field) => field !== "e_invoice" || has("rental")
                )
              : FORM_FIELDS.customerDriver
          }
          title={
            shown === "edit"
              ? customer.name
              : `Kimlik ve ehliyet · ${customer.name}`
          }
          onClose={close}
          onSaved={changed}
        />
      ) : shown === "collect" ? (
        <CollectFor
          customer={id}
          name={customer.name}
          suggested={debt}
          onClose={close}
          onCollected={changed}
        />
      ) : shown === "pay" ? (
        <PayDialog
          customer={named}
          suggested={balance.balance < 0 ? -balance.balance : null}
          onClose={close}
          onPaid={changed}
        />
      ) : shown === "message" ? (
        <Message
          to={{ name: customer.name, phone: customer.phone, asks: [] }}
          onClose={close}
        />
      ) : shown === "wanted" ? (
        <WantedDialog customer={named} onClose={close} onSaved={changed} />
      ) : shown === "deal" ? (
        <NewDealDialog
          start={{ buyer: named }}
          onClose={close}
          onSaved={(deal) => land({ view: "deal", id: deal, isNew: true })}
        />
      ) : shown === "unmerge" && merged !== null ? (
        <AskFirst
          title="Birleştirme geri alınsın mı?"
          description={`${merged.name} yeniden açılır; kendi kiralamaları, satışları, belgeleri ve hesabı ona döner.`}
          confirmLabel="Birleştirmeyi geri al"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await unmerge(merged);
            changed();
          }}
        />
      ) : shown === "merge" ? (
        <MergeDialog
          keep={named}
          phone={customer.phone}
          onClose={close}
          onMerged={changed}
        />
      ) : shown === "risky" ? (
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
          description="Listeden kalkar. Hesabında hareket olan müşteri silinmez."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            const gone = await call<{ version: number }>(
              "party.account:remove",
              { id, version: customer.version }
            );
            land({ view: "customers" });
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
  onEdit,
  onWrite,
}: {
  readonly customer: Customer;
  readonly balance: Parameters<typeof AccountState>[0]["balance"];
  readonly onDriver: () => void;
  readonly onEdit: () => void;
  readonly onWrite: () => void;
}): ReactElement => {
  const { has } = useEngine();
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
      <ContentCard
        title="Bilgiler"
        actions={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.XSMALL}
            onClick={onEdit}
          >
            Bilgileri düzenle
          </WriteButton>
        }
      >
        <FormGrid>
          <Fact label="Telefon">
            {customer.phone === null ? null : (
              <PhoneWithMessage phone={customer.phone} onWrite={onWrite} />
            )}
          </Fact>
          <Fact label="E-posta">{customer.email}</Fact>
          <Fact label="Vergi ya da T.C. kimlik no">{customer.tax_number}</Fact>
          <Fact label="Vergi dairesi">{customer.tax_office}</Fact>
          {has("rental") && (
            <Fact label="e-Fatura mükellefi">
              {customer.e_invoice === true ? "Evet" : "Hayır"}
            </Fact>
          )}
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
            type="button"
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
  isSupplier,
  debts,
}: {
  readonly customer: string;
  /** The company owes this account: the statement says what was paid and what is left to pay. */
  readonly isSupplier: boolean;
  readonly debts: readonly Debt[];
}): ReactElement => {
  const { call, print, excel } = useEngine();
  const [range, setRange] = useState<StatementRange>(EVERY_DAY);
  const statement = useLoad(
    () =>
      call<{ opening: number; rows: readonly StatementLine[] }>(
        "party.account.statement",
        { customer, ...boundsOf(range) }
      ),
    [customer, range.from, range.to]
  );
  const item = {
    output: "account-statement",
    record: customer,
    params: boundsOf(range),
  };
  return (
    <>
      {debts.length > 0 && (
        <TableCard title="Açık borçlar">
          <DataTable<Debt>
            label="Açık borçlar"
            rows={debts}
            getRowKey={(row) => row.movement}
            columns={readOnlyAs("computed", [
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
            ])}
          />
        </TableCard>
      )}
      <StatementTable
        isSupplier={isSupplier}
        rows={(statement.data?.rows ?? []).map((line) => ({
          ...line,
          document: { label: line.label },
        }))}
        opening={statement.data?.opening ?? 0}
        range={range}
        onRangeChange={setRange}
        onPrint={() => print(item)}
        onExport={() => excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText={
          range.from === "" && range.to === ""
            ? "Henüz hareket yok."
            : "Bu tarihler arasında hareket yok."
        }
      />
    </>
  );
};

export { CustomerPage };
