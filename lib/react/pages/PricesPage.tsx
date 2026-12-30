import { formatDay, parseKurus, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  EditableGrid,
  LeaveQuestion,
  ListPage,
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { GridColumn } from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { DAY_TIERS } from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  PriceLine,
  Season,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { RaiseDialog } from "../dialogs/raise";
import { moneyText } from "../kit";
import { Rules } from "../parts/panel";
import type { PricesTab, Route } from "../routes";
import { ExtraSettings, useSeasonSettings } from "./settings-sections";

type Revision = {
  readonly id: string;
  readonly version: number;
  readonly effectiveFrom: string;
  readonly lines: readonly PriceLine[];
};
/** `rates.tariff.read`. */
type Tariff = {
  readonly current: Revision | null;
  readonly draft: Revision | null;
  readonly seasons: readonly Season[];
  readonly history: readonly Revision[];
};
type VehicleClass = { readonly id: string; readonly name: string };

const keyOf = ({ classId, season }: PriceLine): string =>
  `${classId}~${season ?? ""}`;

/** Lira as it is typed ("1.250,50", "1,500") in kuruş; empty: no price; undefined: no amount. */
const kurusOf = (text: string): number | null | undefined => {
  if (text.trim() === "") return null;
  const kurus = parseKurus(text);
  return kurus === null || kurus < 0 ? undefined : kurus;
};
const liraOf = (kurus: number | null): string =>
  kurus === null
    ? ""
    : (kurus / 100).toLocaleString("tr", { maximumFractionDigits: 2 });

/** Every class in every season: what is written, and an empty line where nothing is. */
const gridOf = (
  lines: readonly PriceLine[],
  classes: readonly VehicleClass[],
  seasons: readonly Season[]
): PriceLine[] => {
  const known = new Map(lines.map((line) => [keyOf(line), line]));
  return classes.flatMap(({ id }) =>
    [null, ...seasons.map(({ code }) => code)].map((season) => {
      const empty: PriceLine = {
        classId: id,
        season,
        prices: DAY_TIERS.map(() => null),
        weekend: null,
      };
      return known.get(keyOf(empty)) ?? empty;
    })
  );
};
const isWritten = ({ prices, weekend }: PriceLine): boolean =>
  weekend !== null || prices.some((price) => price !== null);

const SeasonRules = (): ReactElement => (
  <Rules title="Sezonlar" settings={useSeasonSettings()} />
);

/** Fiyatlar: the price list, what is added to a rental, and the seasons. */
const PricesPage = ({
  tab = "list",
}: {
  readonly tab?: PricesTab;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const panels = [
    { id: "list", label: "Fiyatlar", content: <PriceList /> },
    { id: "extras", label: term("extra.plural"), content: <ExtraSettings /> },
    { id: "rules", label: "Kurallar", content: <SeasonRules /> },
  ];
  return (
    <ListPage
      title="Fiyatlar"
      tabs={{
        items: panels.map(({ id, label }) => ({ id, label })),
        activeId: tab,
        onChange: (id) =>
          navigation.replace({ view: "prices", tab: id as PricesTab }),
      }}
      panel={panels.find(({ id }) => id === tab)?.content}
      testId="prices"
    />
  );
};

/** The whole price list, written as a draft and put in force on a day. */
const PriceList = (): ReactElement => {
  const { call } = useEngine();
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [tariff, classes] = await Promise.all([
      call<Tariff>("rates.tariff.read"),
      readAll<VehicleClass>(call, "rates.vehicle-class:list", {
        filters: { active: true },
      }),
    ]);
    return { round, tariff, classes };
  }, [round]);
  const [isDirty, setDirty] = useState(false);
  const [shown, setShown] = useState({ data: load.data, count: 0 });
  // The tab reads again whenever it comes back on view. A list that changed meanwhile, by an import
  // for one, is drawn as it is now; prices being typed stay, and their save says that it changed.
  if (
    load.data !== null &&
    load.data !== shown.data &&
    (!isDirty || load.data.round !== shown.data?.round)
  )
    setShown({ data: load.data, count: shown.count + 1 });
  return (
    <>
      {load.error !== null && (
        <PatternState
          isLoading={false}
          error={load.error}
          onRetry={load.reload}
        >
          {null}
        </PatternState>
      )}
      {load.data !== null && shown.data !== null && (
        <PriceForm
          key={shown.count}
          tariff={shown.data.tariff}
          classes={shown.data.classes}
          isDirty={isDirty}
          onDirty={setDirty}
          onChanged={() => {
            setDirty(false);
            setRound((value) => value + 1);
          }}
        />
      )}
    </>
  );
};

const PriceForm = ({
  tariff: { current, draft, seasons, history },
  classes,
  isDirty,
  onDirty,
  onChanged,
}: {
  readonly tariff: Tariff;
  readonly classes: readonly VehicleClass[];
  readonly isDirty: boolean;
  readonly onDirty: (isDirty: boolean) => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const today = todayIso();
  const shown = draft ?? current;
  const [rows, setRows] = useState(() =>
    gridOf(shown?.lines ?? [], classes, seasons)
  );
  const [from, setFrom] = useState(
    draft?.effectiveFrom ??
      (current !== null && current.effectiveFrom >= today
        ? current.effectiveFrom
        : today)
  );
  const [dialog, setDialog] = useState<"raise" | "discard" | "zero" | null>(
    null
  );
  const save = useFormSave(["effectiveFrom"]);
  const nameOf = (line: PriceLine): string =>
    classes.find(({ id }) => id === line.classId)?.name ?? "";
  const seasonOf = (line: PriceLine): string =>
    line.season === null
      ? seasons.length === 0
        ? "Her gün"
        : "Sezon dışı"
      : (seasons.find(({ code }) => code === line.season)?.name ?? line.season);

  const priceColumn = (
    key: string,
    label: string,
    read: (line: PriceLine) => number | null
  ): GridColumn<PriceLine> => ({
    key,
    label,
    width: "minmax(104px, 1fr)",
    align: "end",
    render: (line) => moneyText(read(line)) ?? "–",
    edit: {
      text: (line) => liraOf(read(line)),
      parse: (text) => {
        const value = kurusOf(text);
        return value === undefined
          ? { error: "Tutarı 1.250 ya da 1.250,50 gibi yazın." }
          : { value };
      },
    },
  });

  /** Saves the draft and answers it. */
  const write = (): Promise<Revision> =>
    call<Revision>("rates.tariff.save", {
      effectiveFrom: from,
      version: draft?.version ?? null,
      lines: rows.filter(isWritten),
    });
  const submit = async (isPublished: boolean): Promise<void> => {
    const isDone = await save.run(async () => {
      const kept = isDirty || draft === null ? await write() : draft;
      if (!isPublished) {
        toast.success("Taslak kaydedildi.", {
          description: "Yürürlüğe koyana kadar eski fiyatlar geçerlidir.",
        });
        return;
      }
      await call("rates.tariff.publish", {
        revision: kept.id,
        version: kept.version,
      });
      toast.success(
        kept.effectiveFrom <= today
          ? "Yeni fiyatlar yürürlükte."
          : `Yeni fiyatlar ${formatDay(kept.effectiveFrom)} günü başlar.`
      );
    });
    if (isDone) onChanged();
  };
  /** The prices of 0 TL, by class and column: a vehicle given for nothing is asked about once. */
  const zeros = rows.flatMap((line) =>
    DAY_TIERS.flatMap(({ label }, index) =>
      line.prices[index] === 0
        ? [
            `${[nameOf(line), ...(line.season === null ? [] : [seasonOf(line)])].join(", ")} (${label})`,
          ]
        : []
    )
  );
  return (
    <>
      <LeaveQuestion isDirty={isDirty} />
      <Alert tone={draft === null ? "info" : "warning"}>
        {draft !== null
          ? "Bu bir taslak: yürürlüğe koyana kadar hesapta kullanılmaz."
          : current === null
            ? "Henüz fiyat yok. Fiyatları yazıp yürürlüğe koyun."
            : `${formatDay(current.effectiveFrom)} gününden beri geçerli fiyatlar. Değiştirirseniz taslak olur.`}
      </Alert>
      {save.error !== null && <Alert tone="danger">{save.error}</Alert>}
      <TableCard
        title="Fiyat listesi"
        toolbar={
          <>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isDirty || shown === null}
              title={isDirty ? "Önce yazdıklarınızı kaydedin." : undefined}
              onClick={() => setDialog("raise")}
            >
              Toplu değiştir
            </WriteButton>
            {draft !== null && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => setDialog("discard")}
              >
                Taslağı sil
              </WriteButton>
            )}
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              isLoading={save.isSaving}
              onClick={() => submit(false)}
            >
              Taslağı kaydet
            </WriteButton>
            <WriteButton
              type="button"
              variant={UIVariant.PRIMARY}
              isLoading={save.isSaving}
              onClick={() => {
                if (zeros.length === 0) return submit(true);
                setDialog("zero");
                return undefined;
              }}
            >
              Yürürlüğe koy
            </WriteButton>
          </>
        }
        testId="price-list"
      >
        <EditableGrid<PriceLine>
          label="Fiyat listesi"
          rows={rows}
          rowKey={keyOf}
          enterMoves="right"
          columns={[
            {
              key: "class",
              label: "Sınıf",
              width: "minmax(140px, 1.4fr)",
              isRowHeader: true,
              render: nameOf,
            },
            {
              key: "season",
              label: "Sezon",
              width: "minmax(110px, 1fr)",
              render: seasonOf,
            },
            ...DAY_TIERS.map(({ field, label }, index) =>
              priceColumn(field, label, ({ prices }) => prices[index] ?? null)
            ),
            priceColumn("weekend", "Hafta sonu farkı", (line) => line.weekend),
          ]}
          onChange={(changes) => {
            onDirty(true);
            setRows((kept) =>
              kept.map((line) =>
                changes
                  .filter(({ rowKey }) => rowKey === keyOf(line))
                  .reduce<PriceLine>((next, { columnKey, value }) => {
                    const amount = value as number | null;
                    return columnKey === "weekend"
                      ? { ...next, weekend: amount }
                      : {
                          ...next,
                          prices: next.prices.map((price, index) =>
                            DAY_TIERS[index]?.field === columnKey
                              ? amount
                              : price
                          ),
                        };
                  }, line)
              )
            );
          }}
          empty={{
            title: "Önce araç sınıflarını yazın.",
            description: "Araçlar › Araç sınıfları'ndan ekleyin.",
          }}
          testId="price-grid"
        />
      </TableCard>
      <ContentCard title="Yürürlük">
        <FormGrid>
          <FormGridItem span={4}>
            <Field
              label="Geçerli olduğu ilk gün"
              hint="Süre toplam gün sayısından bulunur; hafta sonu farkı yalnız 1–3 günlük kiralamaya eklenir."
              error={save.fieldError("effectiveFrom")}
            >
              {(props) => (
                <DateField
                  {...props}
                  value={from}
                  onChange={(event) => {
                    onDirty(true);
                    setFrom(event.target.value);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
        {history.length > 1 && (
          <p>
            {`Önceki listeler: ${history
              .slice(1, 6)
              .map(({ effectiveFrom }) => formatDay(effectiveFrom))
              .join(", ")}`}
          </p>
        )}
      </ContentCard>
      {dialog === "raise" && (
        <RaiseDialog
          classes={classes}
          seasons={seasons}
          from={from}
          onClose={() => setDialog(null)}
          onRaised={onChanged}
        />
      )}
      {dialog === "zero" && (
        <AskFirst
          title="0 TL fiyatla yürürlüğe konsun mu?"
          description={`Bu fiyatlarla araç bedava kiralanır: ${zeros.join("; ")}. Fiyat yoksa hücreyi boş bırakın.`}
          confirmLabel="Yine de yürürlüğe koy"
          isDanger={false}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setDialog(null);
            await submit(true);
          }}
        />
      )}
      {dialog === "discard" && draft !== null && (
        <AskFirst
          title="Fiyat taslağı silinsin mi?"
          description="Yürürlükteki fiyatlar olduğu gibi kalır."
          confirmLabel="Taslağı sil"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await call("rates.tariff.discard", {
              revision: draft.id,
              version: draft.version,
            });
            toast.success("Taslak silindi.");
            onChanged();
          }}
        />
      )}
    </>
  );
};

export { PricesPage };
