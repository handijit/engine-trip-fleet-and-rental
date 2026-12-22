import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  EditableGrid,
  Page,
  TableCard,
  useNavigation,
  useUnsavedWork,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { GridColumn } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { DAY_TIERS } from "@handijitcom/engine-trip-fleet-and-rental";
import type {
  PriceLine,
  Season,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  Button,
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
import { LIST_LIMIT, moneyText, useSave } from "../kit";
import type { Page as RowPage } from "../kit";
import type { Route } from "../routes";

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

/** Lira as it is typed ("1.250,50") in kuruş; empty: no price. */
const kurusOf = (text: string): number | null | undefined => {
  const plain = text.replace(/[\s.]|TL/g, "").replace(",", ".");
  if (plain === "") return null;
  return /^\d+(\.\d{1,2})?$/.test(plain)
    ? Math.round(Number(plain) * 100)
    : undefined;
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

/** Fiyatlar: the whole price list, written as a draft and put in force on a day. */
const PricesPage = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [tariff, classes] = await Promise.all([
      call<Tariff>("rates.tariff.read"),
      call<RowPage<VehicleClass>>("rates.vehicle-class:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
    ]);
    return { round, tariff, classes: classes.rows };
  }, [round]);
  return (
    <Page
      title="Fiyatlar"
      subtitle="Günlük fiyatlar KDV dahildir."
      actions={
        <Button
          variant={UIVariant.SECONDARY}
          onClick={() =>
            navigation.navigate({ view: "settings", section: "prices" })
          }
        >
          Ayarlara dön
        </Button>
      }
      testId="prices"
    >
      {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
      {load.data !== null && (
        <PriceForm
          // A list saved or put in force is read again into a form of its own, once it is there.
          key={load.data.round}
          tariff={load.data.tariff}
          classes={load.data.classes}
          onChanged={() => setRound((value) => value + 1)}
        />
      )}
    </Page>
  );
};

const PriceForm = ({
  tariff: { current, draft, seasons, history },
  classes,
  onChanged,
}: {
  readonly tariff: Tariff;
  readonly classes: readonly VehicleClass[];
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
        ? nextDay(current.effectiveFrom)
        : today)
  );
  const [isDirty, setDirty] = useState(false);
  const [dialog, setDialog] = useState<"raise" | "discard" | null>(null);
  const save = useSave(["effectiveFrom"]);
  useUnsavedWork(isDirty);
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
    if (isDone) {
      setDirty(false);
      onChanged();
    }
  };
  return (
    <>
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
              variant={UIVariant.SECONDARY}
              disabled={isDirty || shown === null}
              title={isDirty ? "Önce yazdıklarınızı kaydedin." : undefined}
              onClick={() => setDialog("raise")}
            >
              Toplu değiştir
            </WriteButton>
            {draft !== null && (
              <WriteButton
                variant={UIVariant.SECONDARY}
                onClick={() => setDialog("discard")}
              >
                Taslağı sil
              </WriteButton>
            )}
            <WriteButton
              variant={UIVariant.SECONDARY}
              isLoading={save.isSaving}
              onClick={() => void submit(false)}
            >
              Taslağı kaydet
            </WriteButton>
            <WriteButton
              variant={UIVariant.PRIMARY}
              isLoading={save.isSaving}
              onClick={() => void submit(true)}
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
            setDirty(true);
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
            description: "Ayarlar › Araç sınıfları'ndan ekleyin.",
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
                    setDirty(true);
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

const nextDay = (day: string): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

export { PricesPage };
