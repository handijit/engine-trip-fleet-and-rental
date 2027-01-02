import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  CREDIT_STATUS_TONES,
  CREDIT_STATUSES,
  DEAL_PAYMENT_WAYS,
  DEAL_STAGE_TONES,
  DEAL_STAGES,
  PAYMENT_WAYS,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DataTable,
  FormGrid,
  StatusBadge,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { AskFirst } from "../dialogs/confirm";
import { DiscountDialog } from "../dialogs/discount";
import { EndingDialog } from "../dialogs/ending";
import { PaymentDialog } from "../dialogs/payment";
import {
  amountMeta,
  useLanding,
  act,
  dayText,
  Fact,
  kmText,
  labelIn,
  useOpen,
} from "../kit";
import { discountLines, discountOfRow } from "../parts/discount";
import { FilesTab, MissingPapers } from "../parts/files";
import { useAsked } from "../parts/reads";
import type { Route } from "../routes";
import type { DealDetail } from "./deal";
import { dealSource, isByCredit } from "./deal";
import {
  CancelDealDialog,
  CreditDialog,
  DeliverDialog,
  EditDealDialog,
} from "./deal-dialogs";
import { readOnlyAs } from "../parts/record-table";
import { Installments, InstallmentsDialog } from "./installments";

/** `deals.distribution.preview`. */
type Distribution = {
  readonly isWritten: boolean;
  readonly price: number;
  readonly cost: number;
  readonly rows: readonly {
    readonly role: string;
    readonly amount: number;
    readonly customer: string | null;
    readonly name: string | null;
  }[];
};
const ROLES: Readonly<Record<string, string>> = {
  gallery: "Bizim payımız",
  partner: "Ortak",
  consignor: "Aracın sahibi",
};

type Dialog =
  | "back"
  | "cancel"
  | "collect"
  | "collectAll"
  | "credit"
  | "deliver"
  | "discount"
  | "edit"
  | "installments"
  | "reopen"
  | { readonly payment: string };

/** What a sale in parts asks for now: the parts whose day has come, else the next one. */
const dueNow = (parts: DealDetail["installments"]): number | null => {
  const open = parts.filter((part) => part.open > 0);
  const late = open.filter(({ dueOn }) => dueOn <= todayIso());
  const [next] = open;
  return next === undefined
    ? null
    : (late.length === 0 ? [next] : late).reduce(
        (sum, part) => sum + part.open,
        0
      );
};

/** Satış: one sale from its down payment to the delivery, with one next step at a time. */
const DealPage = ({
  id,
  tab = "summary",
  isNew = false,
}: {
  readonly id: string;
  readonly tab?: string;
  readonly isNew?: boolean;
}): ReactElement => {
  const { call, has, print } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [dialog, setDialog] = useState<Dialog | null>(isNew ? "collect" : null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<DealDetail>("deals.detail", { deal: id }),
    [id, round]
  );
  const data = load.data;
  const deal = data?.deal ?? null;
  const shown = useAsked(dialog, load.isLoading);
  const close = (): void => {
    setDialog(null);
    // Coming back to the page does not ask again.
    if (isNew) navigation.replace({ view: "deal", id, tab });
  };
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const isOpen =
    deal !== null && !["delivered", "cancelled"].includes(deal.stage);
  /** What is still to be paid of it. */
  const toPay = isOpen ? (deal?.left ?? 0) : (data?.money.open ?? 0);
  const invoice = (): Promise<void> =>
    act(async () => {
      const draft =
        data?.invoices[0] ??
        (await call<{ id: string }>("billing.invoice.draft", {
          source: dealSource(id),
        }));
      land({ view: "invoice", id: draft.id });
    });
  const stepOf = ({
    deal: { credit_status, payment_way, stage },
    invoices,
    money,
  }: DealDetail): {
    label: string;
    onClick: () => void | Promise<void>;
  } | null => {
    const ask = (which: Dialog) => (): void => setDialog(which);
    if (stage === "cancelled") return null;
    if (stage === "delivered")
      return money.open > 0
        ? { label: "Tahsil et", onClick: ask("collect") }
        : invoices.some(({ isFinal }) => isFinal)
          ? null
          : { label: "Fatura hazırla", onClick: invoice };
    if (money.advance === 0 && stage === "deposit")
      return { label: "Kapora al", onClick: ask("collect") };
    if (isByCredit({ payment_way }) && credit_status !== "approved")
      return { label: "Kredi sonucu", onClick: ask("credit") };
    return { label: "Teslim et", onClick: ask("deliver") };
  };
  const step = data === null ? null : stepOf(data);
  const write = (which: Dialog & string, label: string): RecordAction => ({
    id: which,
    label,
    isWrite: true,
    onSelect: () => setDialog(which),
  });
  const paper = (output: string, label: string): RecordAction => ({
    id: output,
    label,
    onSelect: () => print({ output, record: id }),
  });
  const actions: RecordAction[] =
    deal === null || data === null
      ? []
      : [
          ...(isOpen
            ? [
                // Whoever pays the whole price at once, or later, gives no down payment.
                write(
                  step?.label === "Kapora al" ? "collectAll" : "collect",
                  "Tahsil et"
                ),
                ...(step?.label === "Teslim et"
                  ? []
                  : [write("deliver", "Teslim et")]),
                write("discount", "İskonto uygula"),
                write("edit", "Düzenle"),
              ]
            : []),
          // Written once and changed after; what is left is not asked in parts when nothing is.
          ...(deal.stage !== "cancelled" && toPay > 0
            ? [
                write(
                  "installments",
                  data.installments.length === 0
                    ? "Kalanı taksitle"
                    : "Taksitleri değiştir"
                ),
              ]
            : []),
          ...(isOpen && data.installments.length > 0
            ? [
                {
                  id: "no-installments",
                  label: "Taksitleri kaldır",
                  isWrite: true,
                  onSelect: () =>
                    act(async () => {
                      await call("deals.installments", {
                        deal: id,
                        installments: [],
                      });
                      toast.success("Taksitler kaldırıldı.");
                      changed();
                    }),
                },
              ]
            : []),
          paper("sale-protocol", "Ön protokolü yazdır"),
          ...(deal.stage === "delivered"
            ? [
                paper("delivery-slip", "Teslim belgesini yazdır"),
                paper("profit-statement", "Kâr dağıtım dökümünü yazdır"),
                ...(step?.label === "Fatura hazırla"
                  ? []
                  : [
                      {
                        id: "invoice",
                        label: "Faturayı aç",
                        isWrite: true,
                        onSelect: invoice,
                      },
                    ]),
                // Offered only while it can be done.
                ...(data.canTakeBack
                  ? [{ ...write("back", "Teslimi geri al"), isDanger: true }]
                  : []),
              ]
            : []),
          ...(isOpen
            ? [{ ...write("cancel", "Satışı iptal et"), isDanger: true }]
            : []),
          ...(deal.stage === "cancelled"
            ? [write("reopen", "İptali geri al")]
            : []),
        ];
  return (
    <>
      <RecordPage
        title={deal === null ? "Satış" : `${deal.plate} · ${deal.buyer_name}`}
        {...(deal === null
          ? {}
          : {
              reference: deal.code,
              status: {
                label: labelIn(DEAL_STAGES, deal.stage) ?? "",
                tone: DEAL_STAGE_TONES[deal.stage] ?? "neutral",
              },
              meta: [
                deal.code,
                deal.title,
                amountMeta(
                  deal.net,
                  deal.stage === "cancelled" ? 0 : deal.left
                ),
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        {...(step === null ? {} : { nextStep: { ...step, isWrite: true } })}
        back={{
          label: "Satışlar",
          onClick: () => navigation.navigate({ view: "deals" }),
        }}
        actions={actions}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "deal", id, tab: next })
        }
        testId="deal"
        tabs={
          data === null
            ? []
            : [
                {
                  id: "summary",
                  label: "Özet",
                  frame: "cards",
                  content: <SummaryTab detail={data} onChanged={changed} />,
                },
                {
                  id: "account",
                  label: "Tahsilat",
                  frame: "cards",
                  content: (
                    <MoneyTab
                      detail={data}
                      onPayment={(payment) => setDialog({ payment })}
                    />
                  ),
                },
                {
                  id: "tradein",
                  label: "Takas",
                  frame: "cards",
                  content: <TradeinTab detail={data} />,
                },
                ...(has("attachments")
                  ? [
                      {
                        id: "files",
                        label: "Belgeler",
                        content: (
                          <FilesTab type={dealSource(id).type} id={id} />
                        ),
                      },
                    ]
                  : []),
                {
                  id: "shares",
                  label: "Kâr dağıtımı",
                  frame: "cards",
                  content: <SharesTab key={round} deal={id} />,
                },
              ]
        }
      />
      {data === null ||
      deal === null ||
      shown === null ? null : typeof shown === "object" ? (
        <PaymentDialog
          movement={shown.payment}
          onClose={close}
          onChanged={changed}
        />
      ) : shown === "collect" ? (
        <CollectFor
          source={dealSource(id)}
          name={deal.buyer_name}
          verb={data.money.advance === 0 && isOpen ? "Kapora al" : "Tahsil et"}
          suggested={
            isOpen && data.money.advance === 0
              ? 0
              : (dueNow(data.installments) ?? toPay)
          }
          onClose={close}
          onCollected={changed}
        />
      ) : shown === "collectAll" ? (
        <CollectFor
          source={dealSource(id)}
          name={deal.buyer_name}
          suggested={deal.left}
          onClose={close}
          onCollected={changed}
        />
      ) : shown === "installments" ? (
        <InstallmentsDialog
          deal={deal}
          left={toPay}
          parts={data.installments}
          onClose={close}
          onDone={changed}
        />
      ) : shown === "credit" ? (
        <CreditDialog deal={deal} onClose={close} onDone={changed} />
      ) : shown === "discount" ? (
        <DiscountDialog
          record="deals.deal"
          id={id}
          name={deal.buyer_name}
          total={deal.price}
          value={discountOfRow(deal).discount}
          onClose={close}
          onDone={changed}
        />
      ) : shown === "deliver" ? (
        <DeliverDialog
          deal={deal}
          onClose={close}
          onDone={() => {
            changed();
            // What the sale left and to whom is what is looked at next.
            land({ view: "deal", id, tab: "shares" }, "replace");
          }}
        />
      ) : shown === "edit" ? (
        <EditDealDialog
          deal={deal}
          tradein={
            data.tradein === null
              ? null
              : {
                  id: data.tradein.id,
                  name: [data.tradein.plate, data.tradein.title]
                    .filter(Boolean)
                    .join(" · "),
                }
          }
          onClose={close}
          onDone={changed}
        />
      ) : shown === "reopen" ? (
        <AskFirst
          title="Satışın iptali geri alınsın mı?"
          description="Araç yeniden bu alıcıya ayrılır. Geri verdiğiniz para varsa verilmiş sayılır."
          confirmLabel="İptali geri al"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await call("deals.reopen", { deal: id });
            toast.success("İptal geri alındı.");
            changed();
          }}
        />
      ) : shown === "cancel" ? (
        <CancelDealDialog
          deal={deal}
          taken={data.money.taken}
          onClose={close}
          onDone={changed}
        />
      ) : (
        <EndingDialog
          title={`Teslimi geri al · ${deal.plate}`}
          note="Satış yeniden teslim bekler; alıcının borcu ve pay kayıtları kalkar, alınan para satışta kalır."
          submitLabel="Teslimi geri al"
          testId="undeliver-dialog"
          onClose={close}
          onEnd={async ({ reason }) => {
            await call("deals.deliver.reverse", { deal: id, reason });
            toast.success("Teslim geri alındı.");
            changed();
          }}
        />
      )}
    </>
  );
};

/** Özet: the vehicle and its buyer, how it is paid, and what the sale still waits for. */
const SummaryTab = ({
  detail: {
    deal,
    exemption,
    missing,
    money: { taken },
    vehicle,
  },
  onChanged,
}: {
  readonly detail: DealDetail;
  readonly onChanged: () => void;
}): ReactElement => {
  const open = useOpen();
  return (
    <>
      {missing.length > 0 && deal.stage !== "cancelled" && (
        <MissingPapers
          title="Teslimden önce tamamlayın"
          id={vehicle.id}
          missing={missing}
          onAdded={onChanged}
        />
      )}
      {vehicle.ownership !== "consignment" && deal.net < vehicle.cost && (
        <Alert tone="warning">
          {`Satış fiyatı aracın maliyetinin ${formatMoney((vehicle.cost - deal.net) as never)} altında.`}
        </Alert>
      )}
      {deal.stage === "cancelled" && taken > 0 && (
        <Alert tone="info">
          Alınan para geri verilmedi; alıcının hesabında duruyor.{" "}
          <Reference text="Hesabını aç" onOpen={open("customer", deal.buyer)} />
        </Alert>
      )}
      {exemption !== "" && <Alert tone="info">{exemption}</Alert>}
      <ContentCard title="Satış">
        <FormGrid>
          <Fact label="Araç">
            <Reference
              text={`${vehicle.plate} · ${vehicle.title}`}
              onOpen={open("stock-vehicle", vehicle.id)}
            />
          </Fact>
          <Fact label="Alıcı">
            <Reference
              text={deal.buyer_name}
              onOpen={open("customer", deal.buyer)}
            />
          </Fact>
          {discountLines(deal.net, discountOfRow(deal)).map(
            ({ term, description }) => (
              <Fact key={term} label={term}>
                {description}
              </Fact>
            )
          )}
          <Fact label="Satış fiyatı">{formatMoney(deal.net as never)}</Fact>
          <Fact label="Ödeme yolu">
            {labelIn(DEAL_PAYMENT_WAYS, deal.payment_way)}
          </Fact>
          <Fact label="Noter günü">{dayText(deal.notary_on)}</Fact>
          <Fact label="Teslim günü">{dayText(deal.delivered_on)}</Fact>
          {isByCredit(deal) && (
            <>
              <Fact label="Kredi">
                {[
                  deal.credit_bank,
                  deal.credit_amount === null
                    ? null
                    : formatMoney(deal.credit_amount as never),
                ]
                  .filter(Boolean)
                  .join(" · ") || null}
              </Fact>
              <Fact label="Kredi durumu">
                {deal.credit_status === null ? null : (
                  <StatusBadge
                    tone={CREDIT_STATUS_TONES[deal.credit_status] ?? "neutral"}
                  >
                    {labelIn(CREDIT_STATUSES, deal.credit_status)}
                  </StatusBadge>
                )}
              </Fact>
            </>
          )}
          {deal.stage === "delivered" && (
            <>
              <Fact label="Teslimdeki km">
                {kmText(deal.km_at_delivery ?? null)}
              </Fact>
              <Fact label="Araçla verilenler">{deal.handed_items}</Fact>
            </>
          )}
          {deal.below_min_reason !== null && (
            <Fact label="En düşük fiyatın altında satma nedeni" span={12}>
              {deal.below_min_reason}
            </Fact>
          )}
          {deal.cancel_reason !== null && (
            <Fact label="İptal nedeni" span={12}>
              {deal.cancel_reason}
            </Fact>
          )}
          <Fact label="Not" span={12}>
            {deal.note}
          </Fact>
        </FormGrid>
      </ContentCard>
    </>
  );
};

/** Tahsilat: what the buyer pays with, what came and what is left. */
const MoneyTab = ({
  detail: { deal, installments, invoices, money },
  onPayment,
}: {
  readonly detail: DealDetail;
  readonly onPayment: (id: string) => void;
}): ReactElement => {
  const open = useOpen();
  return (
    <>
      <ContentCard title="Hesap" testId="deal-money">
        <TotalsList
          items={[
            ...discountLines(deal.net, discountOfRow(deal)),
            {
              term: "Satış fiyatı",
              description: formatMoney(deal.net as never),
            },
            ...(
              [
                ["Takas değeri", money.tradein],
                ["Alınan kapora", money.advance],
                ["Tahsil edilen", money.collected],
                ["Müşterinin hesabındaki alacaktan", money.credit],
              ] as const
            )
              .filter(([, amount]) => amount !== 0)
              .map(([term, amount]) => ({
                term,
                description: formatMoney(amount as never),
              })),
            {
              term: "Kalan",
              description: formatMoney(deal.left as never),
              isTotal: true,
            },
          ]}
        />
        {money.elsewhere > 0 && (
          <Alert tone="info">
            {`Kapora ve takasın ${formatMoney(money.elsewhere as never)} tutarı bu satışa sayılmadı; müşterinin önceki borcunu kapattı ya da hesabında duruyor.`}
          </Alert>
        )}
      </ContentCard>
      <Installments parts={installments} />
      <TableCard title="Alınan ödemeler">
        <DataTable<DealDetail["money"]["payments"][number]>
          label="Alınan ödemeler"
          rows={money.payments}
          getRowKey={(row) => row.id}
          onRowActivate={(row) => onPayment(row.id)}
          emptyMessage="Henüz ödeme alınmadı."
          columns={readOnlyAs("final", [
            {
              key: "date",
              label: "Tarih",
              isAlwaysVisible: true,
              render: (row) => formatDay(row.date),
            },
            {
              key: "number",
              label: "Makbuz",
              render: (row) => row.number ?? "–",
            },
            {
              key: "what",
              isWrapped: true,
              label: "Ne için",
              render: (row) => (row.isAdvance ? "Kapora" : "Tahsilat"),
            },
            {
              key: "method",
              label: "Ödeme türü",
              render: (row) => labelIn(PAYMENT_WAYS, row.method) ?? "–",
            },
            {
              key: "amount",
              label: "Tutar",
              isMoney: true,
              isAlwaysVisible: true,
              render: (row) => formatMoney(row.amount as never),
            },
          ])}
        />
      </TableCard>
      {invoices.length > 0 && (
        <TableCard title="Faturalar">
          <DataTable<DealDetail["invoices"][number]>
            label="Faturalar"
            rows={invoices}
            getRowKey={(row) => row.id}
            columns={readOnlyAs("final", [
              {
                key: "number",
                label: "No",
                isAlwaysVisible: true,
                render: (row) => (
                  <Reference
                    text={row.number ?? "Taslak"}
                    onOpen={open("invoice", row.id)}
                  />
                ),
              },
              {
                key: "date",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                key: "payable",
                label: "Tutar",
                isMoney: true,
                isAlwaysVisible: true,
                render: (row) => formatMoney(row.payable as never),
              },
            ])}
          />
        </TableCard>
      )}
    </>
  );
};

/** Takas: the vehicle the buyer gives in part payment. */
const TradeinTab = ({
  detail: { deal, tradein },
}: {
  readonly detail: DealDetail;
}): ReactElement => {
  const open = useOpen();
  return (
    <ContentCard title="Takas aracı">
      {tradein === null ? (
        <p>
          Bu satışta takas yok. Takas aracını önce Alım ve takas&apos;ta
          değerlendirin, sonra satışı düzenleyip seçin.
        </p>
      ) : (
        <FormGrid>
          <Fact label="Araç">
            <Reference
              text={[tradein.plate, tradein.title].filter(Boolean).join(" · ")}
              onOpen={open("appraisal", tradein.id)}
            />
          </Fact>
          <Fact label="Takas değeri">
            {deal.tradein_value === null
              ? null
              : formatMoney(deal.tradein_value as never)}
          </Fact>
          <Fact label="Stok araç">
            {tradein.stockVehicle === null ? (
              "Teslimde stoğa girer"
            ) : (
              <Reference
                text={tradein.plate}
                onOpen={open("stock-vehicle", tradein.stockVehicle)}
              />
            )}
          </Fact>
        </FormGrid>
      )}
    </ContentCard>
  );
};

/** Kâr dağıtımı: what the sale leaves and whose it is; written when the vehicle is given. */
const SharesTab = ({ deal }: { readonly deal: string }): ReactElement => {
  const { call } = useEngine();
  const open = useOpen();
  const load = useLoad(
    () => call<Distribution>("deals.distribution.preview", { deal }),
    [deal]
  );
  const data = load.data;
  return (
    <>
      {data !== null && !data.isWritten && (
        <Alert tone="info">
          Bugünkü maliyetle hesaplandı; paylar araç teslim edilince ortaklara
          yazılır.
        </Alert>
      )}
      {data !== null && (
        <ContentCard title="Satıştan kalan" testId="deal-profit">
          <TotalsList
            items={[
              {
                term: "Satış fiyatı",
                description: formatMoney(data.price as never),
              },
              { term: "Maliyet", description: formatMoney(data.cost as never) },
              {
                term: "Kalan",
                description: formatMoney((data.price - data.cost) as never),
                isTotal: true,
              },
            ]}
          />
        </ContentCard>
      )}
      <TableCard title="Paylar">
        <DataTable<Distribution["rows"][number]>
          label="Paylar"
          rows={data?.rows ?? []}
          getRowKey={(row) => `${row.role}:${row.customer ?? ""}`}
          isLoading={load.isLoading && data === null}
          error={load.error}
          columns={readOnlyAs("computed", [
            {
              key: "role",
              isWrapped: true,
              label: "Kimin",
              isAlwaysVisible: true,
              render: (row) =>
                row.customer === null ? (
                  (ROLES[row.role] ?? row.role)
                ) : (
                  <Reference
                    text={row.name}
                    onOpen={open("customer", row.customer)}
                  />
                ),
            },
            {
              key: "kind",
              isWrapped: true,
              label: "Pay",
              render: (row) => ROLES[row.role] ?? row.role,
            },
            {
              key: "amount",
              label: "Tutar",
              isMoney: true,
              isAlwaysVisible: true,
              render: (row) => formatMoney(row.amount as never),
            },
          ])}
        />
      </TableCard>
    </>
  );
};

export { DealPage };
