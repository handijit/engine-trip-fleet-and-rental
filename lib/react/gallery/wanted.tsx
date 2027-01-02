import { formatMoney } from "@handijitcom/app-kit";
import {
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  FORM_FIELDS,
  WANTED_STATE_TONES,
  WANTED_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  DataTable,
  FormGrid,
  Modal,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { customerBox } from "../dialogs/customer";
import { Message } from "../dialogs/message";
import { EndingDialog } from "../dialogs/ending";
import {
  act,
  dayText,
  Fact,
  kmText,
  labelIn,
  moneyText,
  phoneText,
  useOpen,
  useAskedWindow,
} from "../kit";
import type { Named } from "../kit";
import { moneyColumn } from "../parts/columns";
import { listTab, TabbedList } from "../parts/list";
import type { Route, WantedTab } from "../routes";
import { Unread } from "../parts/reads";
import { readOnlyAs } from "../parts/record-table";

/** A wanted vehicle as `wanted.wanted:list` answers it. */
type Wanted = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly customer: string;
  readonly customer_name: string;
  readonly phone: string | null;
  readonly sought: string;
  readonly budget_max: number | null;
  readonly expires_on: string | null;
  readonly note: string | null;
  readonly state: string;
  readonly matches: number;
  readonly is_to_tell: boolean;
  readonly close_reason: string | null;
};
/** A stock vehicle that fits, as `wanted.matches` answers it. */
type Match = {
  readonly id: string;
  readonly plate: string;
  readonly title: string;
  readonly model_year: number | null;
  readonly km: number | null;
  readonly price: number | null;
};
/** Someone who waits for a vehicle like the one asked about. */
type Waiting = {
  readonly id: string;
  readonly customer: string;
  readonly name: string;
  readonly sought: string;
  readonly budget: number | null;
  readonly isToTell: boolean;
};

const wantedColumns = (
  isOfCustomer = false
): readonly DataTableColumn<Wanted>[] => [
  ...(isOfCustomer
    ? []
    : [
        {
          key: "customer_name",
          isWrapped: true,
          label: "Müşteri",
          isAlwaysVisible: true,
          render: (row: Wanted) => row.customer_name,
        },
      ]),
  {
    key: "sought",
    isWrapped: true,
    label: "Aranan",
    isAlwaysVisible: true,
    render: (row) => row.sought,
  },
  moneyColumn("budget_max", "Bütçe", (row) => row.budget_max),
  {
    key: "matches",
    label: "Eşleşen araç",
    isNumeric: true,
    render: (row) => (row.matches === 0 ? "–" : String(row.matches)),
  },
  {
    key: "state",
    label: "Durum",
    render: (row) =>
      row.is_to_tell ? (
        <StatusBadge tone="danger">Haber verilecek</StatusBadge>
      ) : (
        <StatusBadge tone={WANTED_STATE_TONES[row.state] ?? "neutral"}>
          {labelIn(WANTED_STATES, row.state)}
        </StatusBadge>
      ),
  },
  {
    key: "expires_on",
    label: "Son gün",
    render: (row) => dayText(row.expires_on) ?? "–",
  },
  ...(isOfCustomer
    ? []
    : [
        {
          key: "phone",
          label: "Telefon",
          render: (row: Wanted) => phoneText(row.phone) ?? "–",
        },
      ]),
  {
    key: "note",
    isWrapped: true,
    label: "Not",
    render: (row) => row.note ?? "–",
  },
];

const isClosed = ({ state }: Wanted): boolean => state === "closed";

/** "Haber ver": the message with the vehicle in it; written, the waiting line goes. */
const TellDialog = ({
  wanted,
  customer,
  vehicle,
  isToTell,
  onClose,
}: {
  readonly wanted: string;
  readonly customer: string;
  readonly vehicle: Omit<Match, "id" | "plate">;
  readonly isToTell: boolean;
  /** Closed; told when the message went out. */
  readonly onClose: (isTold: boolean) => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const [isTold, setTold] = useState(false);
  const card = useLoad(
    () => call<Named & { phone: string | null }>("party.account:get", customer),
    [customer]
  );
  if (card.data === null)
    return (
      <Unread title="Mesaj yaz" read={card} onClose={() => onClose(false)} />
    );
  return (
    <Message
      to={{
        name: card.data.name,
        phone: card.data.phone,
        asks: [
          {
            kind: "wantedMatch",
            values: {
              araç: vehicle.title,
              yıl:
                vehicle.model_year === null ? "" : String(vehicle.model_year),
              km: kmText(vehicle.km) ?? "",
              fiyat: moneyText(vehicle.price) ?? "",
            },
          },
        ],
      }}
      onSent={() => {
        if (isTold || !isToTell) return;
        setTold(true);
        void act(() => call("wanted.told", { wanted }));
      }}
      onClose={() => onClose(isTold)}
    />
  );
};

/** Yeni arayış or düzenle. */
const WantedDialog = ({
  row = null,
  customer = null,
  onClose,
  onSaved,
}: {
  readonly row?: Wanted | null;
  /** Whose it is, when it is opened on the customer's page. */
  readonly customer?: Named | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const known =
    row === null ? customer : { id: row.customer, name: row.customer_name };
  return (
    <ProgramRecordDialog
      record="wanted"
      row={row}
      fields={FORM_FIELDS.wanted}
      {...(row === null && customer !== null
        ? { initial: { customer: customer.id } }
        : {})}
      title={row === null ? "Yeni arayış" : "Arayışı düzenle"}
      renderField={{ customer: customerBox(known) }}
      onClose={onClose}
      onSaved={(saved) => {
        const matches = Number(saved["matches"] ?? 0);
        toast.success(
          matches === 0
            ? "Arayış kaydedildi."
            : `Arayış kaydedildi; stokta uyan ${String(matches)} araç var.`
        );
        onSaved();
      }}
      testId="wanted-dialog"
    />
  );
};

/** One wanted vehicle: what fits it in the stock, and the customer told of it. */
const WantedPanel = ({
  row,
  onClose,
  onChanged,
}: {
  readonly row: Wanted;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const openPage = useOpen();
  // The panel closes as it leads on: it would stand over the list on the way back.
  const open = (view: "customer" | "stock-vehicle", id: string | null) => {
    const go = openPage(view, id);
    return go === undefined
      ? undefined
      : (): void => {
          onClose();
          go();
        };
  };
  const [step, setStep] = useState<"close" | "edit" | Match | null>(null);
  const load = useLoad(
    () =>
      call<{ vehicles: readonly Match[] }>("wanted.matches", {
        wanted: row.id,
      }),
    [row.id]
  );
  const back = (): void => setStep(null);
  if (step === "edit")
    return <WantedDialog row={row} onClose={back} onSaved={onChanged} />;
  if (step === "close")
    return (
      <EndingDialog
        title="Arayışı kapat"
        submitLabel="Kapat"
        onClose={back}
        onEnd={async ({ reason }) => {
          await call("wanted.close", { wanted: row.id, reason });
          toast.success("Arayış kapatıldı.");
          onChanged();
        }}
        testId="close-wanted-dialog"
      />
    );
  if (step !== null)
    return (
      <TellDialog
        wanted={row.id}
        customer={row.customer}
        vehicle={step}
        isToTell={row.is_to_tell}
        onClose={(isTold) => (isTold ? onChanged() : back())}
      />
    );
  const isOpen = row.state !== "closed";
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`${row.customer_name} · ${row.sought}`}
      size="document"
      testId="wanted-panel"
      {...(isOpen
        ? {
            footer: (
              <>
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() => setStep("close")}
                >
                  Arayışı kapat
                </WriteButton>
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() => setStep("edit")}
                >
                  Düzenle
                </WriteButton>
              </>
            ),
          }
        : {})}
    >
      <FormGrid>
        <Fact label="Müşteri">
          <Reference
            text={row.customer_name}
            onOpen={open("customer", row.customer)}
          />
        </Fact>
        <Fact label="Bütçe">{moneyText(row.budget_max)}</Fact>
        <Fact label="Son gün">{dayText(row.expires_on)}</Fact>
        <Fact label="Not" span={12}>
          {row.note}
        </Fact>
        {row.close_reason !== null && (
          <Fact label="Kapanış nedeni" span={12}>
            {row.close_reason}
          </Fact>
        )}
      </FormGrid>
      {isOpen && (
        <DataTable<Match>
          label="Stokta uyan araçlar"
          rows={load.data?.vehicles ?? []}
          getRowKey={(vehicle) => vehicle.id}
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          emptyMessage="Stokta uyan araç yok. Uygun bir araç girince burada görünür ve Bugün'de haber verilir."
          columns={readOnlyAs("page", [
            {
              key: "vehicle",
              isWrapped: true,
              label: "Uyan araç",
              isAlwaysVisible: true,
              render: (vehicle) => (
                <Reference
                  text={`${vehicle.plate} · ${vehicle.title}`}
                  onOpen={open("stock-vehicle", vehicle.id)}
                />
              ),
            },
            {
              key: "year",
              label: "Yıl",
              render: (vehicle) => vehicle.model_year ?? "–",
            },
            {
              key: "km",
              label: "Km",
              render: (vehicle) => kmText(vehicle.km) ?? "–",
            },
            {
              key: "price",
              label: "Fiyat",
              isMoney: true,
              render: (vehicle) =>
                vehicle.price === null
                  ? "–"
                  : formatMoney(vehicle.price as never),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isAlwaysVisible: true,
              render: (vehicle) => (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.SMALL}
                  onClick={() => setStep(vehicle)}
                >
                  Haber ver
                </WriteButton>
              ),
            },
          ])}
        />
      )}
    </Modal>
  );
};

const EMPTY: Readonly<
  Record<WantedTab, { readonly title: string; readonly description: string }>
> = {
  matched: {
    title: "Stokla eşleşen arayış yok.",
    description: "Aranan özelliklere uyan araç stoğa girince burada görünür.",
  },
  open: {
    title: "Açık arayış yok.",
    description: "Müşterinin aradığı aracı yazın; uygunu gelince haber verin.",
  },
  closed: {
    title: "Kapanan arayış yok.",
    description: "Kapattığınız ve süresi biten arayışlar burada durur.",
  },
};

/** Arayışlar: what customers wait for, those the stock has first. */
const WantedPage = ({ tab }: { readonly tab?: WantedTab }): ReactElement => {
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useAskedWindow("isAdding");
  const [opened, setOpened] = useState<Wanted | null>(null);
  const [round, setRound] = useState(0);
  const changed = (): void => {
    setAdding(false);
    setOpened(null);
    setRound(round + 1);
  };
  const add = { label: "Yeni arayış", onClick: () => setAdding(true) };
  return (
    <>
      <TabbedList
        title="Arayışlar"
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "wanted", tab: id as WantedTab })
        }
        primaryAction={add}
        tabs={WANTED_STATES.map(({ value, label }) =>
          listTab<Wanted>({
            id: value,
            label,
            channel: "wanted.wanted",
            filters: { state: [value] },
            noun: "arayış",
            placeholder: "Müşteri, marka ya da model",
            columns: wantedColumns(),
            isClosed,
            onOpen: setOpened,
            empty: {
              ...EMPTY[value],
              ...(value === "closed" ? {} : { action: add }),
            },
          })
        )}
        testId="wanted"
      />
      {isAdding && (
        <WantedDialog onClose={() => setAdding(false)} onSaved={changed} />
      )}
      {opened !== null && (
        <WantedPanel
          row={opened}
          onClose={() => setOpened(null)}
          onChanged={changed}
        />
      )}
    </>
  );
};

/** On a stock vehicle's page: who waits for one like it. */
const WaitingFor = ({
  vehicle,
  about,
}: {
  readonly vehicle: string;
  readonly about: Omit<Match, "id" | "plate">;
}): ReactElement | null => {
  const { call } = useEngine();
  const open = useOpen();
  const [round, setRound] = useState(0);
  const [telling, setTelling] = useState<Waiting | null>(null);
  const load = useLoad(
    () => call<{ wanted: readonly Waiting[] }>("wanted.matches", { vehicle }),
    [vehicle, round]
  );
  const rows = load.data?.wanted ?? [];
  return rows.length === 0 ? null : (
    <>
      <TableCard title="Bu aracı arayanlar">
        <DataTable<Waiting>
          label="Bu aracı arayanlar"
          rows={rows}
          getRowKey={(row) => row.id}
          columns={readOnlyAs("page", [
            {
              key: "name",
              isWrapped: true,
              label: "Müşteri",
              isAlwaysVisible: true,
              render: (row) => (
                <Reference
                  text={row.name}
                  onOpen={open("customer", row.customer)}
                />
              ),
            },
            {
              key: "sought",
              isWrapped: true,
              label: "Aranan",
              render: (row) => row.sought,
            },
            {
              key: "budget",
              label: "Bütçe",
              isMoney: true,
              render: (row) => moneyText(row.budget) ?? "–",
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isAlwaysVisible: true,
              render: (row) => (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.SMALL}
                  onClick={() => setTelling(row)}
                >
                  {row.isToTell ? "Haber ver" : "Yeniden yaz"}
                </WriteButton>
              ),
            },
          ])}
        />
      </TableCard>
      {telling !== null && (
        <TellDialog
          wanted={telling.id}
          customer={telling.customer}
          vehicle={about}
          isToTell={telling.isToTell}
          onClose={() => {
            setTelling(null);
            setRound(round + 1);
          }}
        />
      )}
    </>
  );
};

export type { Wanted };
export {
  isClosed as isWantedClosed,
  WaitingFor,
  wantedColumns,
  WantedDialog,
  WantedPage,
  WantedPanel,
};
