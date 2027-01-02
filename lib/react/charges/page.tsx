import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { useNavigation, WriteButton } from "@handijitcom/app-kit/react";
import {
  CHARGE_KINDS,
  CHARGE_STATE_TONES,
  CHARGE_STATES,
  FORM_FIELDS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
  FormGrid,
  FormGridItem,
  formatMoney,
  Modal,
  StatusBadge,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { AskFirst } from "../dialogs/confirm";
import { Message } from "../dialogs/message";
import { EndingDialog } from "../dialogs/ending";
import {
  act,
  dayText,
  Fact,
  labelIn,
  MoneyField,
  moneyText,
  phoneText,
  TextField,
  wallText,
} from "../kit";
import type { Page } from "../kit";
import { leftColumn, moneyColumn } from "../parts/columns";
import { listTab, TabbedList } from "../parts/list";
import type { ListTab } from "../parts/list";
import { Unread } from "../parts/reads";
import type { Rental } from "../rental/types";
import type { ChargesTab, Route } from "../routes";

type Charge = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly charge_kind: string;
  readonly plate: string;
  readonly occurred_at: string;
  readonly amount: number;
  readonly fee_amount: number | null;
  readonly total: number;
  readonly paid: number | null;
  /** Owed of one on the renter's account; null of one that is not. */
  readonly left: number | null;
  readonly vehicle_name: string | null;
  readonly phone: string | null;
  readonly place: string | null;
  readonly document_no: string | null;
  readonly notified_on: string | null;
  readonly due_on: string | null;
  readonly note: string | null;
  readonly contract: string | null;
  readonly contract_code: string | null;
  readonly party_name: string | null;
  readonly state: string;
  readonly driver_notice_on: string | null;
  readonly waive_reason: string | null;
};

const columns: readonly DataTableColumn<Charge>[] = [
  {
    key: "plate",
    label: "Plaka",
    isAlwaysVisible: true,
    render: (row) => row.plate,
  },
  {
    key: "vehicle_name",
    isWrapped: true,
    label: "Marka ve model",
    render: (row) => row.vehicle_name || "–",
  },
  {
    key: "party_name",
    isWrapped: true,
    label: "Kiracı",
    isAlwaysVisible: true,
    render: (row) => row.party_name ?? "–",
  },
  {
    key: "charge_kind",
    label: "Tür",
    render: (row) => labelIn(CHARGE_KINDS, row.charge_kind),
  },
  // Until it is charged there is no fee on it: what is typed is the whole of it.
  moneyColumn("amount", "Toplam", (row) => row.total),
  moneyColumn("paid", "Ödenen", (row) => row.paid),
  leftColumn((row) => row.left),
  {
    key: "state",
    label: "Durum",
    isAlwaysVisible: true,
    render: (row) => (
      <StatusBadge tone={CHARGE_STATE_TONES[row.state] ?? "neutral"}>
        {labelIn(CHARGE_STATES, row.state)}
      </StatusBadge>
    ),
  },
  {
    key: "occurred_at",
    label: "Ne zaman",
    render: (row) => wallText(row.occurred_at),
  },
  {
    key: "due_on",
    label: "Son gün",
    render: (row) => dayText(row.due_on) ?? "–",
  },
  {
    key: "place",
    isWrapped: true,
    label: "Yer",
    render: (row) => row.place ?? "–",
  },
  {
    key: "phone",
    label: "Telefon",
    render: (row) => phoneText(row.phone) ?? "–",
  },
  {
    key: "document_no",
    label: "Belge no",
    render: (row) => row.document_no ?? "–",
  },
  {
    key: "contract_code",
    label: "Sözleşme no",
    render: (row) => row.contract_code ?? "–",
  },
];

const WAITING: readonly string[] = ["unmatched", "matched", "late"];
const MATCHED = { state: ["matched", "late"], matched: true };

/** Kiracıya yansıt: the rows ticked, or every one that waits; each becomes its renter's debt. */
const ChargeDialog = ({
  rows,
  count,
  onClose,
  onDone,
}: {
  /** Null: every matched one. */
  readonly rows: readonly Charge[] | null;
  readonly count: number;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [fee, setFee] = useState<number | null>(null);
  const save = useFormSave(["fee"]);
  const everyId = async (): Promise<string[]> =>
    (
      await readAll<Charge>(call, "charges.chargeback:list", {
        filters: MATCHED,
      })
    ).map(({ id }) => id);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kiracıya yansıt"
      description={`${count.toLocaleString("tr")} kayıt kiracıların hesabına borç yazılır, kiralamaların fatura taslağı hazırlanır.`}
      submitLabel="Yansıt"
      isSubmitting={save.isSaving}
      isDirty={fee !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { charged, total, withoutFee } = await call<{
            charged: number;
            total: number;
            withoutFee: number;
          }>("charges.charge", {
            charges: rows?.map(({ id }) => id) ?? (await everyId()),
            fee: fee ?? 0,
          });
          toast.success(
            `${charged.toLocaleString("tr")} kayıt, ${formatMoney(total)} yansıtıldı.`,
            withoutFee === 0
              ? {}
              : {
                  description: `${withoutFee.toLocaleString("tr")} tüketiciye hizmet bedeli yazılmadı (Kiralama Yön. md. 13/7).`,
                }
          );
        });
        if (isDone) onDone();
      }}
      size="compact"
      testId="charge-dialog"
    >
      <MoneyField
        label="Kayıt başına hizmet bedeli"
        value={fee}
        onChange={setFee}
        error={save.fieldError("fee")}
        hint="İsteğe bağlı; yalnız ticari kiracılara yazılır."
      />
    </WriteFormDialog>
  );
};

/** Bildirim yazısı: the letter that asks for the fine to be written to its driver. */
const LetterDialog = ({
  charge,
  onClose,
  onDone,
}: {
  readonly charge: Charge;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const [office, setOffice] = useState("");
  const save = useFormSave(["office"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Sürücü bildirim yazısı"
      description={`${charge.party_name ?? ""} adına, ${charge.plate} plakalı araç için.`}
      submitLabel="Yazdır"
      isSubmitting={save.isSaving}
      isDirty={office !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          await call("charges.driverNotice", { charge: charge.id, office });
          await print({ output: "driver-notice", record: charge.id });
        });
        if (isDone) onDone();
      }}
      size="compact"
      testId="letter-dialog"
    >
      <TextField
        label="Yazının gideceği kurum"
        isRequired
        value={office}
        error={save.fieldError("office")}
        placeholder="İl Emniyet Müdürlüğü Trafik Şubesi"
        onChange={setOffice}
      />
    </WriteFormDialog>
  );
};

/** "Mesaj yaz" to the charge's renter, with what they are asked to pay. */
const ChargeMessage = ({
  charge,
  onClose,
}: {
  readonly charge: Charge;
  readonly onClose: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<Rental>("rental.contract.detail", { contract: charge.contract }),
    [charge.contract]
  );
  if (load.data === null)
    return <Unread title="Mesaj yaz" read={load} onClose={onClose} />;
  const { name, phone } = load.data.customer;
  return (
    <Message
      to={{
        name,
        phone,
        asks: [
          {
            kind: "charge",
            values: {
              plaka: charge.plate,
              tür: (
                labelIn(CHARGE_KINDS, charge.charge_kind) ?? ""
              ).toLocaleLowerCase("tr-TR"),
              tarih: wallText(charge.occurred_at),
              tutar: moneyText(charge.total),
            },
          },
        ],
      }}
      onClose={onClose}
    />
  );
};

type Step =
  "charge" | "collect" | "edit" | "letter" | "message" | "remove" | "waive";

/** One toll or fine: whose it is and what can be done with it. */
const ChargePanel = ({
  charge,
  onClose,
  onChanged,
}: {
  readonly charge: Charge;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [step, setStep] = useState<Step | null>(null);
  const [isDisputing, setDisputing] = useState(false);
  const { contract, id, state } = charge;
  const isWaiting = WAITING.includes(state);
  const back = (): void => setStep(null);
  const name = charge.party_name ?? charge.plate;
  if (step === "edit")
    return (
      <ProgramRecordDialog
        record="chargeback"
        row={charge}
        fields={FORM_FIELDS.charge}
        title="Kaydı düzenle"
        onClose={back}
        onSaved={() => {
          toast.success("Kayıt güncellendi.");
          onChanged();
        }}
      />
    );
  if (step === "charge")
    return (
      <ChargeDialog
        rows={[charge]}
        count={1}
        onClose={back}
        onDone={onChanged}
      />
    );
  if (step === "letter")
    return <LetterDialog charge={charge} onClose={back} onDone={onChanged} />;
  if (step === "collect")
    return (
      <CollectFor
        source={{ type: TRIP_RECORD_TYPES.chargeback, id }}
        name={name}
        suggested={charge.left ?? charge.total}
        onClose={back}
        onCollected={onChanged}
      />
    );
  if (step === "waive")
    return (
      <EndingDialog
        title="Yansıtmaktan vazgeç"
        note="Kiracının borcu varsa kalkar; kayıt durur."
        submitLabel="Vazgeç"
        onClose={back}
        onEnd={async ({ reason }) => {
          await call("charges.waive", { charges: [id], reason });
          toast.success("Yansıtmaktan vazgeçildi.");
          onChanged();
        }}
        testId="waive-dialog"
      />
    );
  if (step === "remove")
    return (
      <AskFirst
        title="Kayıt silinsin mi?"
        description="Yanlış girilen kayıt içindir."
        confirmLabel="Sil"
        onClose={back}
        onConfirm={async () => {
          await call("charges.chargeback:remove", {
            id,
            version: charge.version,
          });
          toast.success("Kayıt silindi.");
          onChanged();
        }}
      />
    );
  if (step === "message")
    return <ChargeMessage charge={charge} onClose={back} />;
  if (isDisputing)
    return (
      <AskFirst
        title={
          state === "disputed" ? "İtiraz bitti mi?" : "İtiraz yazılsın mı?"
        }
        description={
          state === "disputed"
            ? "Kayıt yeniden tahsil bekleyenlere döner. İtiraz kabul edildiyse Vazgeç'i kullanın."
            : "Kayıt İtirazlı sekmesine geçer; borç sonuç gelene dek durur."
        }
        confirmLabel={state === "disputed" ? "İtiraz bitti" : "İtiraz yaz"}
        isDanger={false}
        onClose={() => setDisputing(false)}
        onConfirm={async () => {
          await call("charges.dispute", {
            charge: id,
            isOpen: state !== "disputed",
          });
          toast.success(
            state === "disputed" ? "İtiraz kapandı." : "İtiraz yazıldı."
          );
          onChanged();
        }}
      />
    );
  const button = (label: string, onClick: () => void): ReactElement => (
    <WriteButton
      type="button"
      key={label}
      variant={UIVariant.SECONDARY}
      onClick={onClick}
    >
      {label}
    </WriteButton>
  );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`${labelIn(CHARGE_KINDS, charge.charge_kind) ?? ""} · ${charge.plate}`}
      size="standard"
      testId="charge-panel"
      footer={
        <>
          {contract !== null && (
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => {
                onClose();
                navigation.navigate({ view: "rental", id: contract });
              }}
            >
              Kiralamayı aç
            </Button>
          )}
          {isWaiting && button("Sil", () => setStep("remove"))}
          {isWaiting && button("Düzenle", () => setStep("edit"))}
          {(isWaiting || state === "disputed" || state === "charged") &&
            button("Vazgeç", () => setStep("waive"))}
          {["charged", "disputed"].includes(state) &&
            button(state === "disputed" ? "İtiraz bitti" : "İtiraz yaz", () =>
              setDisputing(true)
            )}
          {contract !== null && button("Mesaj yaz", () => setStep("message"))}
          {contract !== null &&
            charge.charge_kind === "traffic_fine" &&
            button("Bildirim yazısı bas", () => setStep("letter"))}
          {isWaiting && contract !== null && (
            <WriteButton
              type="button"
              variant={UIVariant.PRIMARY}
              onClick={() => setStep("charge")}
            >
              Kiracıya yansıt
            </WriteButton>
          )}
          {state === "charged" && (
            <WriteButton
              type="button"
              variant={UIVariant.PRIMARY}
              onClick={() => setStep("collect")}
            >
              Tahsil et
            </WriteButton>
          )}
        </>
      }
    >
      <FormGrid>
        {contract === null && (
          <FormGridItem span={12}>
            <Alert tone="info">
              Araç o sırada kirada görünmüyor. Teslimi sonradan yazdıysanız
              listede Yeniden eşleştir&apos;e basın.
            </Alert>
          </FormGridItem>
        )}
        <Fact label="Ne zaman">{wallText(charge.occurred_at)}</Fact>
        <Fact label="Tutar">
          {charge.fee_amount === null
            ? formatMoney(charge.amount)
            : `${formatMoney(charge.total)} (${formatMoney(charge.fee_amount)} hizmet bedeli)`}
        </Fact>
        <Fact label="Durum">{labelIn(CHARGE_STATES, state)}</Fact>
        <Fact label="Kiracı">{charge.party_name}</Fact>
        <Fact label="Kiralama">{charge.contract_code}</Fact>
        <Fact label="Belge no">{charge.document_no}</Fact>
        <Fact label="Yer" span={12}>
          {charge.place}
        </Fact>
        <Fact label="Tebliğ günü">{dayText(charge.notified_on)}</Fact>
        <Fact label="Son gün">{dayText(charge.due_on)}</Fact>
        <Fact label="Bildirim yazısı">{dayText(charge.driver_notice_on)}</Fact>
        {charge.waive_reason !== null && (
          <Fact label="Vazgeçme nedeni" span={12}>
            {charge.waive_reason}
          </Fact>
        )}
        <Fact label="Not" span={12}>
          {charge.note}
        </Fact>
      </FormGrid>
    </Modal>
  );
};

const TABS: readonly {
  readonly id: ChargesTab;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly empty: string;
  readonly text: string;
}[] = [
  {
    id: "unmatched",
    label: "Eşleşmeyen",
    filters: { state: ["unmatched", "late"], matched: false },
    empty: "Eşleşmeyen kayıt yok.",
    text: "Araç ofisteyken gelen ceza ve geçişler burada durur.",
  },
  {
    id: "matched",
    label: "Kiracıya yansıtılacak",
    filters: MATCHED,
    empty: "Yansıtılacak kayıt yok.",
    text: "Dosya yükleyin; kiracısı bulunan ceza ve geçişler burada toplanır.",
  },
  {
    id: "charged",
    label: "Tahsil bekleyen",
    filters: { state: ["charged"] },
    empty: "Tahsil bekleyen kayıt yok.",
    text: "Kiracıya yansıtılıp ödenmeyen kayıtlar burada görünür.",
  },
  {
    id: "disputed",
    label: "İtirazlı",
    filters: { state: ["disputed"] },
    empty: "İtirazlı kayıt yok.",
    text: "İtiraz edilen kayıtlar sonuçlanana dek burada durur.",
  },
  {
    id: "all",
    label: "Tümü",
    filters: {},
    empty: "Henüz ceza ya da geçiş yok.",
    text: "HGS dökümünü ya da ceza listesini yükleyin, tek tek de ekleyebilirsiniz.",
  },
];

/** Ceza ve geçişler: what came from the road, and whose it is. */
const ChargesPage = ({
  tab,
  charge,
}: {
  readonly tab?: ChargesTab;
  readonly charge?: string;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [round, setRound] = useState(0);
  const [opened, setOpened] = useState<Charge | null>(null);
  const [isAdding, setAdding] = useState(false);
  const [charging, setCharging] = useState<{
    rows: readonly Charge[] | null;
    count: number;
  } | null>(null);
  const [waiving, setWaiving] = useState<readonly Charge[] | null>(null);
  const asked = useLoad(
    () =>
      charge === undefined
        ? Promise.resolve(null)
        : call<Charge>("charges.chargeback:get", charge),
    [charge]
  );
  const shown = opened ?? asked.data;
  /** Closed, the route no longer asks for it: its line on Bugün opens it again. */
  const close = (): void => {
    setOpened(null);
    if (charge !== undefined)
      navigation.replace({
        view: "charges",
        ...(tab === undefined ? {} : { tab }),
      });
  };
  const changed = (): void => {
    close();
    setCharging(null);
    setWaiving(null);
    setAdding(false);
    setRound((value) => value + 1);
  };
  const upload = {
    label: "Dosya yükle",
    onClick: () => navigation.navigate({ view: "charges-import" }),
  };
  const chargeAll = (): Promise<void> =>
    act(async () => {
      const { total } = await call<Page<Charge>>("charges.chargeback:list", {
        filters: MATCHED,
        limit: 1,
      });
      if (total === 0) toast.info("Yansıtılacak kayıt yok.");
      else setCharging({ rows: null, count: total });
    });
  const tabs: readonly ListTab[] = TABS.map(
    ({ id, label, filters, empty, text }) =>
      listTab<Charge>({
        id,
        label,
        channel: "charges.chargeback",
        filters,
        noun: "kayıt",
        placeholder: "Plaka, kiracı, yer ya da belge no",
        columns,
        onOpen: setOpened,
        ...(id === "matched"
          ? {
              bulk: [
                { label: "Vazgeç", onSelect: setWaiving },
                {
                  label: "Kiracıya yansıt",
                  onSelect: (rows: readonly Charge[]) =>
                    setCharging({ rows, count: rows.length }),
                },
              ],
            }
          : {}),
        empty: {
          title: empty,
          description: text,
          ...(id === "all" || id === "matched" ? { action: upload } : {}),
        },
      })
  );
  return (
    <>
      <TabbedList
        title={term("chargeback.plural")}
        tabs={tabs}
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "charges", tab: id as ChargesTab })
        }
        primaryAction={
          tab === "matched"
            ? { label: "Hepsini yansıt", onClick: chargeAll }
            : upload
        }
        moreActions={[
          ...(tab === "matched"
            ? [
                {
                  id: "upload",
                  label: upload.label,
                  isWrite: true,
                  onSelect: upload.onClick,
                },
              ]
            : []),
          {
            id: "add",
            label: "Yeni ceza ya da geçiş",
            isWrite: true,
            onSelect: () => setAdding(true),
          },
          {
            id: "match",
            label: "Yeniden eşleştir",
            isWrite: true,
            onSelect: () =>
              act(async () => {
                const { matched, left } = await call<{
                  matched: number;
                  left: number;
                }>("charges.match", {});
                toast.success(
                  `${matched.toLocaleString("tr")} kayıt eşleşti, ${left.toLocaleString("tr")} kayıt kaldı.`
                );
                changed();
              }),
          },
        ]}
        testId="charges"
      />
      {opened === null && (
        <Unread title="Ceza ya da geçiş" read={asked} onClose={close} />
      )}
      {shown !== null && (
        <ChargePanel
          key={shown.id}
          charge={shown}
          onClose={close}
          onChanged={changed}
        />
      )}
      {isAdding && (
        <ProgramRecordDialog
          record="chargeback"
          fields={FORM_FIELDS.charge}
          title="Yeni ceza ya da geçiş"
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            toast.success(
              row["contract"] === null || row["contract"] === undefined
                ? "Kaydedildi; araç o sırada kirada değildi."
                : `Kaydedildi; kiracısı ${String(row["party_name"])}.`
            );
            changed();
          }}
        />
      )}
      {charging !== null && (
        <ChargeDialog
          {...charging}
          onClose={() => setCharging(null)}
          onDone={changed}
        />
      )}
      {waiving !== null && (
        <EndingDialog
          title={`${String(waiving.length)} kayıttan vazgeç`}
          submitLabel="Vazgeç"
          onClose={() => setWaiving(null)}
          onEnd={async ({ reason }) => {
            await call("charges.waive", {
              charges: waiving.map(({ id }) => id),
              reason,
            });
            toast.success("Yansıtmaktan vazgeçildi.");
            changed();
          }}
          testId="waive-many-dialog"
        />
      )}
    </>
  );
};

export { ChargesPage };
