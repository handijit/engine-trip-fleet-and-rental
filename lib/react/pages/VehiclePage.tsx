import { formatDateTime, formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  RecordPage,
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
  BODIES,
  FUELS,
  GEARS,
  TRIP_RECORD_TYPES,
  VEHICLE_STATE_TONES,
  VEHICLE_STATES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DataTable,
  FormGrid,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { ReasonDialog } from "../dialogs/reason";
import {
  MeterDialog,
  PlanDialog,
  SendDialog,
  UpkeepDialog,
} from "../dialogs/upkeep";
import type { Plan } from "../dialogs/upkeep";
import {
  nextStepOn,
  act,
  dayText,
  Fact,
  kmText,
  labelIn,
  moneyText,
  wallText,
} from "../kit";
import { DamageTab } from "../parts/damage";
import { ExpenseDialog, ExpensesTab } from "../parts/expenses";
import { FilesTab } from "../parts/files";
import { Related } from "../parts/related";
import { contractColumns } from "../rental/list";
import type { ContractRow } from "../rental/list";
import type { Route } from "../routes";

type Vehicle = {
  readonly id: string;
  readonly version: number;
  readonly plate: string;
  readonly title: string;
  readonly model_year: number | null;
  readonly vin: string | null;
  readonly color: string | null;
  readonly body: string | null;
  readonly fuel: string | null;
  readonly transmission: string | null;
  readonly vehicle_class: string | null;
  readonly vehicle_class_name: string | null;
  readonly inspection_on: string | null;
  readonly insurance_on: string | null;
  readonly casco_on: string | null;
  readonly hgs_tag_no: string | null;
  readonly km: number | null;
  readonly state: string;
  readonly status_note: string | null;
  readonly status_until: string | null;
};
type Reading = {
  readonly id: string;
  readonly at: string;
  readonly km: number;
  readonly note: string;
  readonly flag: string | null;
  readonly isTrusted: boolean;
  readonly isVoided: boolean;
};

type Plain = "edit" | "papers" | "expense" | "send" | "meter" | "remove";
type Dialog =
  | { readonly kind: Plain }
  | { readonly kind: "upkeep"; readonly plan: string | null }
  | { readonly kind: "plan"; readonly plan: Plan | null }
  | { readonly kind: "plan-remove"; readonly plan: Plan }
  | { readonly kind: "void"; readonly reading: Reading };

/** Araç: the card, what it cost, its damage, its maintenance and its files. */
const VehiclePage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // What the tabs read again after an act.
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const year = todayIso().slice(0, 4);
    const [vehicle, plans, readings, profit] = await Promise.all([
      call<Vehicle>("vehicles.vehicle:get", id),
      has("upkeep")
        ? call<readonly Plan[]>("upkeep.plan.list", { vehicle: id })
        : [],
      call<readonly Reading[]>("vehicles.meter.history", { vehicle: id }),
      call<Profit>("vehicles.profit", {
        vehicle: id,
        from: `${year}-01-01`,
        to: `${year}-12-31`,
      }),
    ]);
    return { vehicle, plans, readings, profit };
  }, [id, round]);
  const vehicle = load.data?.vehicle ?? null;
  const plans = load.data?.plans ?? [];
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const ask = (kind: Plain) => (): void => setDialog({ kind });
  const isOff =
    vehicle !== null &&
    ["maintenance", "damaged", "out_of_service"].includes(vehicle.state);
  const about =
    vehicle === null
      ? null
      : {
          id,
          plate: vehicle.plate,
          km: vehicle.km,
          classId: vehicle.vehicle_class,
        };
  const step = nextStepOn(
    tab,
    !has("upkeep")
      ? { label: "Masraf ekle", isWrite: true, onClick: ask("expense") }
      : isOff
        ? {
            label: "Müsait yap",
            isWrite: true,
            onClick: () =>
              void act(async () => {
                await call("upkeep.back", { vehicle: id });
                toast.success(`${vehicle.plate} müsait.`);
                changed();
              }),
          }
        : { label: "Bakıma al", isWrite: true, onClick: ask("send") }
  );
  return (
    <>
      <RecordPage
        title={vehicle?.plate ?? term("vehicle")}
        {...(vehicle === null
          ? {}
          : {
              status: {
                label: labelIn(VEHICLE_STATES, vehicle.state) ?? "",
                tone: VEHICLE_STATE_TONES[vehicle.state] ?? "neutral",
              },
              meta: [
                vehicle.title,
                vehicle.vehicle_class_name,
                kmText(vehicle.km),
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("vehicle.plural"),
          onClick: () => navigation.navigate({ view: "vehicles" }),
        }}
        {...step.button}
        actions={[
          ...step.menu,
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: ask("edit"),
          },
          ...(has("upkeep")
            ? [
                {
                  id: "expense",
                  label: "Masraf ekle",
                  isWrite: true,
                  onSelect: ask("expense"),
                },
              ]
            : []),
          {
            id: "meter",
            label: "Km yaz",
            isWrite: true,
            onSelect: ask("meter"),
          },
          {
            id: "card",
            label: "Araç kartını yazdır",
            onSelect: () => void print({ output: "vehicle-card", record: id }),
          },
          {
            id: "label",
            label: "Plaka etiketi yazdır",
            onSelect: () => void print({ output: "plate-label", record: id }),
          },
          {
            id: "remove",
            label: "Sil",
            isDanger: true,
            isWrite: true,
            onSelect: ask("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "vehicle", id, tab: next })
        }
        isLoading={load.isLoading && vehicle === null}
        error={load.error}
        onRetry={load.reload}
        testId="vehicle"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              load.data === null ? null : (
                <SummaryTab
                  vehicle={load.data.vehicle}
                  profit={load.data.profit}
                  plans={plans}
                  onPapers={ask("papers")}
                />
              ),
          },
          {
            id: "expenses",
            label: "Masraflar",
            frame: "cards",
            content: (
              <ExpensesTab
                vehicle={id}
                round={round}
                onAdd={ask("expense")}
                onChanged={changed}
              />
            ),
          },
          {
            id: "damage",
            label: "Hasar",
            frame: "cards",
            content: (
              <DamageTab vehicle={id} round={round} onChanged={changed} />
            ),
          },
          ...(has("upkeep")
            ? [
                {
                  id: "upkeep",
                  label: "Bakım",
                  frame: "cards" as const,
                  content: (
                    <UpkeepTab
                      plans={plans}
                      readings={load.data?.readings ?? []}
                      onDialog={setDialog}
                      onConfirm={(reading) =>
                        void act(async () => {
                          await call("vehicles.meter.confirm", {
                            reading: reading.id,
                          });
                          toast.success("Km onaylandı.");
                          changed();
                        })
                      }
                    />
                  ),
                },
              ]
            : []),
          ...(has("attachments")
            ? [
                {
                  id: "files",
                  label: "Belgeler",
                  content: (
                    <FilesTab type={TRIP_RECORD_TYPES.vehicle} id={id} />
                  ),
                },
              ]
            : []),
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
                      filters={{ vehicle: [id] }}
                      columns={contractColumns("vehicle")}
                      noun="kiralama"
                      empty="Bu araç henüz kiralanmadı."
                      onOpen={(row) =>
                        navigation.navigate({ view: "rental", id: row.id })
                      }
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
      {vehicle === null || about === null || dialog === null ? null : (
        <Dialogs
          dialog={dialog}
          vehicle={vehicle}
          about={about}
          plans={plans}
          onClose={close}
          onChanged={changed}
        />
      )}
    </>
  );
};

/** The page's dialog, one at a time. */
const Dialogs = ({
  dialog,
  vehicle,
  about,
  plans,
  onClose,
  onChanged,
}: {
  readonly dialog: Dialog;
  readonly vehicle: Vehicle;
  readonly about: Parameters<typeof SendDialog>[0]["vehicle"];
  readonly plans: readonly Plan[];
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const shared = { vehicle: about, onClose, onSaved: onChanged };
  switch (dialog.kind) {
    case "edit":
    case "papers":
      return (
        <ProgramRecordDialog
          record="vehicle"
          row={vehicle}
          fields={
            dialog.kind === "edit"
              ? FORM_FIELDS.vehicleCard
              : FORM_FIELDS.vehiclePapers
          }
          title={
            dialog.kind === "edit"
              ? vehicle.plate
              : `Evrak bitişleri · ${vehicle.plate}`
          }
          onClose={onClose}
          onSaved={onChanged}
        />
      );
    case "expense":
      return (
        <ExpenseDialog
          vehicle={vehicle.id}
          plate={vehicle.plate}
          onClose={onClose}
          onSaved={onChanged}
        />
      );
    case "send":
      return <SendDialog {...shared} />;
    case "meter":
      return <MeterDialog {...shared} />;
    case "upkeep":
      return <UpkeepDialog {...shared} plans={plans} plan={dialog.plan} />;
    case "plan":
      return <PlanDialog {...shared} plan={dialog.plan} />;
    case "plan-remove":
      return (
        <AskFirst
          title={`${dialog.plan.name} planı silinsin mi?`}
          description="Bundan sonrası hatırlatılmaz; yapılan bakımların masrafı kayıtlarda durur."
          confirmLabel="Sil"
          onClose={onClose}
          onConfirm={async () => {
            await call("upkeep.plan.remove", {
              plan: dialog.plan.id,
              version: dialog.plan.version,
            });
            toast.success("Bakım planı silindi.");
            onChanged();
          }}
        />
      );
    case "void":
      return (
        <ReasonDialog
          title="Km kaydını iptal et"
          description={`${formatDateTime(dialog.reading.at)} · ${kmText(dialog.reading.km) ?? ""}`}
          submitLabel="İptal et"
          onClose={onClose}
          onSubmit={async (reason) => {
            await call("vehicles.meter.void", {
              reading: dialog.reading.id,
              reason,
            });
            toast.success("Km kaydı iptal edildi.");
            onChanged();
          }}
        />
      );
    case "remove":
      return (
        <AskFirst
          title={`${vehicle.plate} silinsin mi?`}
          description="Araç listeden kalkar. Masrafı ya da kiralaması olan araç silinmez; onun durumunu Hizmet dışı yapın."
          confirmLabel="Sil"
          onClose={onClose}
          onConfirm={async () => {
            await call("vehicles.vehicle:remove", {
              id: vehicle.id,
              version: vehicle.version,
            });
            navigation.navigate({ view: "vehicles" });
            toast.success(`${vehicle.plate} silindi.`);
          }}
        />
      );
  }
};

/** What the vehicle brought and cost in this year (`vehicles.profit`). */
type Profit = {
  readonly income: number;
  readonly expense: number;
  readonly net: number;
};

/** Özet: why it is away, the papers' end days, the next maintenance, its profit, the card. */
const SummaryTab = ({
  vehicle,
  profit,
  plans,
  onPapers,
}: {
  readonly vehicle: Vehicle;
  readonly profit: Profit;
  readonly plans: readonly Plan[];
  readonly onPapers: () => void;
}): ReactElement => {
  const today = todayIso();
  const paper = (day: string | null): ReactElement | string | null =>
    day !== null && day < today ? (
      <StatusBadge tone="danger">{`${formatDay(day)} · geçti`}</StatusBadge>
    ) : (
      dayText(day)
    );
  return (
    <>
      {vehicle.status_note !== null && (
        <Alert
          tone="warning"
          title={labelIn(VEHICLE_STATES, vehicle.state) ?? ""}
        >
          {[
            vehicle.status_note,
            vehicle.status_until === null
              ? null
              : `dönüş ${wallText(vehicle.status_until)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Alert>
      )}
      <ContentCard
        title="Evrak bitişleri"
        actions={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.XSMALL}
            onClick={onPapers}
          >
            Tarihleri değiştir
          </WriteButton>
        }
        testId="papers"
      >
        <FormGrid>
          <Fact label="Muayene">{paper(vehicle.inspection_on)}</Fact>
          <Fact label="Trafik sigortası">{paper(vehicle.insurance_on)}</Fact>
          <Fact label="Kasko">{paper(vehicle.casco_on)}</Fact>
        </FormGrid>
      </ContentCard>
      {plans.length > 0 && (
        <ContentCard title="Sıradaki bakım">
          <FormGrid>
            {plans.map((plan) => (
              <Fact key={plan.id} label={plan.name}>
                {nextOf(plan, today)}
              </Fact>
            ))}
          </FormGrid>
        </ContentCard>
      )}
      <ContentCard title="Bu yılın kârlılığı">
        <FormGrid>
          <Fact label="Gelir (KDV hariç)">{moneyText(profit.income)}</Fact>
          <Fact label="Masraf (KDV hariç)">{moneyText(profit.expense)}</Fact>
          <Fact label="Net">{moneyText(profit.net)}</Fact>
        </FormGrid>
      </ContentCard>
      <ContentCard title="Araç bilgileri">
        <FormGrid>
          <Fact label="Km">{kmText(vehicle.km)}</Fact>
          <Fact label="Şasi no">{vehicle.vin}</Fact>
          <Fact label="Renk">{vehicle.color}</Fact>
          <Fact label="Kasa tipi">{labelIn(BODIES, vehicle.body)}</Fact>
          <Fact label="Yakıt">{labelIn(FUELS, vehicle.fuel)}</Fact>
          <Fact label="Vites">{labelIn(GEARS, vehicle.transmission)}</Fact>
          <Fact label="HGS etiket no">{vehicle.hgs_tag_no}</Fact>
        </FormGrid>
      </ContentCard>
    </>
  );
};

/** When a plan is due: its day, its km, or both. */
const nextText = ({ nextOn, nextKm }: Plan): string =>
  [dayText(nextOn), kmText(nextKm)].filter(Boolean).join(" ya da ");

/** The same, in red once its day or its km has passed. */
const nextOf = (plan: Plan, today: string): ReactElement | string =>
  plan.isKmDue || (plan.dueOn !== null && plan.dueOn < today) ? (
    <StatusBadge tone="danger">{`${nextText(plan)} · geçti`}</StatusBadge>
  ) : (
    nextText(plan)
  );

/** Bakım: the plans with what is next, and the km readings. */
const UpkeepTab = ({
  plans,
  readings,
  onDialog,
  onConfirm,
}: {
  readonly plans: readonly Plan[];
  readonly readings: readonly Reading[];
  readonly onDialog: (dialog: Dialog) => void;
  readonly onConfirm: (reading: Reading) => void;
}): ReactElement => {
  const today = todayIso();
  return (
    <>
      <TableCard
        title="Bakım planları"
        toolbar={
          <>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => onDialog({ kind: "plan", plan: null })}
            >
              Plan ekle
            </WriteButton>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => onDialog({ kind: "upkeep", plan: null })}
            >
              Bakımı kaydet
            </WriteButton>
          </>
        }
        testId="plans"
      >
        <DataTable<Plan>
          label="Bakım planları"
          rows={plans}
          getRowKey={(row) => row.id}
          onRowActivate={(row) => onDialog({ kind: "plan", plan: row })}
          emptyMessage="Bu aracın bakım planı yok."
          columns={[
            {
              key: "name",
              label: "Bakım",
              isAlwaysVisible: true,
              render: (row) => row.name,
            },
            {
              key: "every",
              label: "Aralık",
              render: (row) =>
                [
                  row.everyMonths === null
                    ? null
                    : `${String(row.everyMonths)} ay`,
                  kmText(row.everyKm),
                ]
                  .filter(Boolean)
                  .join(" ya da "),
            },
            {
              key: "last",
              label: "Son yapılan",
              render: (row) =>
                [
                  dayText(row.lastOn ?? row.startOn),
                  kmText(row.lastKm ?? row.startKm),
                ]
                  .filter(Boolean)
                  .join(" · ") || "–",
            },
            {
              key: "next",
              label: "Sıradaki",
              render: (row) => nextOf(row, today),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isPrintHidden: true,
              render: (row) => (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  onClick={(event) => {
                    event.stopPropagation();
                    onDialog({ kind: "plan-remove", plan: row });
                  }}
                >
                  Sil
                </WriteButton>
              ),
            },
          ]}
        />
      </TableCard>
      <TableCard
        title="Km kayıtları"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => onDialog({ kind: "meter" })}
          >
            Km yaz
          </WriteButton>
        }
        testId="readings"
      >
        <DataTable<Reading>
          label="Km kayıtları"
          rows={readings}
          getRowKey={(row) => row.id}
          emptyMessage="Henüz km yazılmadı."
          columns={[
            {
              key: "at",
              label: "Tarih",
              isAlwaysVisible: true,
              render: (row) => formatDateTime(row.at),
            },
            {
              key: "km",
              label: "Km",
              isNumeric: true,
              render: (row) => kmText(row.km),
            },
            {
              key: "status",
              label: "Durum",
              render: (row) =>
                row.isVoided ? (
                  <StatusBadge tone="neutral">İptal</StatusBadge>
                ) : row.isTrusted ? (
                  <StatusBadge tone="success">Geçerli</StatusBadge>
                ) : (
                  <StatusBadge tone="danger">Şüpheli</StatusBadge>
                ),
            },
            {
              key: "note",
              label: "Not",
              render: (row) => (row.note === "" ? "–" : row.note),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isPrintHidden: true,
              render: (row) =>
                row.isVoided ? null : (
                  <>
                    {!row.isTrusted && (
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        size={UISize.XSMALL}
                        onClick={() => onConfirm(row)}
                      >
                        Doğru, onayla
                      </WriteButton>
                    )}{" "}
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.XSMALL}
                      onClick={() => onDialog({ kind: "void", reading: row })}
                    >
                      İptal et
                    </WriteButton>
                  </>
                ),
            },
          ]}
        />
      </TableCard>
    </>
  );
};

export { VehiclePage };
