import { ProgramRefusalError } from "@handijitcom/app-kit";
import { useNavigation, Wizard, WriteButton } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { WireCell } from "@handijitcom/data";
import {
  Alert,
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Select,
  StatusBadge,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useLanding, act, dayText, wallText } from "../kit";
import type { Route } from "../routes";
import { readOnlyAs } from "../parts/record-table";

type RoadFile = "fine" | "toll";
type Cells = readonly WireCell[];
type Sheet = {
  readonly fileName: string;
  readonly headers: readonly string[];
  readonly rows: readonly Cells[];
  readonly firstRow: number;
};
type Mapping = Readonly<Record<string, number | null>>;
type State = "duplicate" | "failed" | "matched" | "office";
/** `charges.import.preview`. */
type Preview = {
  readonly fields: readonly {
    readonly key: string;
    readonly label: string;
    readonly required: boolean;
  }[];
  readonly mapping: Mapping;
  readonly missing: readonly string[];
  readonly counts: Readonly<Record<State, number>>;
  readonly rows: readonly {
    readonly row: number;
    readonly state: State;
    readonly text: string;
    readonly plate: string;
    readonly at: string;
    readonly amount: number;
    readonly place: string;
    readonly renter: string;
  }[];
};

const FILES = [
  { value: "toll", label: "HGS dökümü" },
  { value: "fine", label: "Ceza listesi" },
] as const;
const STATES: Readonly<
  Record<
    State,
    { label: string; tone: "danger" | "info" | "neutral" | "success" }
  >
> = {
  matched: { label: "Kiracısı bulundu", tone: "success" },
  office: { label: "Araç ofisteydi", tone: "info" },
  duplicate: { label: "Önce yazılmış", tone: "neutral" },
  failed: { label: "Alınmaz", tone: "danger" },
};
/** The rows above a file's headings that are looked through: a bank's title, a date range. */
const TITLE_ROWS = 20;
/** A column that is not read. */
const NONE = "";

/** Why a file cannot be used, said as a refusal is: a plain fault's words are never shown. */
const refusal = (message: string): ProgramRefusalError =>
  new ProgramRefusalError({ ok: false, code: "INVALID", message });

/** A sheet read from its headings on: the row that names the plate's column. */
const sheetOf = (fileName: string, rows: readonly Cells[]): Sheet => {
  const at = Math.max(
    0,
    rows.slice(0, TITLE_ROWS).findIndex((cells) =>
      cells.some((cell) =>
        String(cell ?? "")
          .toLocaleLowerCase("tr-TR")
          .includes("plaka")
      )
    )
  );
  return {
    fileName,
    headers: (rows[at] ?? []).map((cell) => String(cell ?? "")),
    rows: rows.slice(at + 1),
    firstRow: at + 2,
  };
};

/** Dosya yükle: the file, its columns, whose each row is, and only then the writing. */
const ChargesImportPage = (): ReactElement => {
  const { call, client } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const [file, setFile] = useState<RoadFile>("toll");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [index, setIndex] = useState(0);
  const request = {
    file,
    headers: sheet?.headers ?? [],
    rows: sheet?.rows ?? [],
    firstRow: sheet?.firstRow ?? 2,
    ...(mapping === null ? {} : { mapping }),
  };
  const preview = useLoad(
    () =>
      sheet === null
        ? Promise.resolve(null)
        : call<Preview>("charges.import.preview", request),
    [file, sheet, mapping]
  );
  const data = preview.data;
  const pick = (): Promise<void> =>
    act(async () => {
      const { fileName, sheets, error } = await client.transfer.readSheet({
        withTime: true,
      });
      if (error !== null) throw refusal(error);
      if (fileName === null) return;
      const filled = sheets.find(({ rows }) => rows.length > 1);
      if (filled === undefined) throw refusal("Dosyada satır yok.");
      const read = sheetOf(fileName, filled.rows);
      const { missing } = await call<Preview>("charges.import.preview", {
        file,
        headers: read.headers,
        rows: read.rows.slice(0, 1),
      });
      setMapping(null);
      setSheet(read);
      // Every column known: straight to whose each row is, the columns one step back.
      setIndex(missing.length === 0 ? 2 : 1);
    });
  const back = (): void => navigation.navigate({ view: "charges" });
  const save = async (): Promise<void> => {
    const { created, matched, skipped } = await call<{
      created: number;
      matched: number;
      skipped: number;
    }>("charges.import", request);
    toast.success(
      `${created.toLocaleString("tr")} kayıt alındı, ${matched.toLocaleString("tr")} kaydın kiracısı bulundu.`,
      skipped === 0
        ? {}
        : { description: `${skipped.toLocaleString("tr")} satır alınmadı.` }
    );
    land(
      {
        view: "charges",
        tab: matched > 0 ? "matched" : "unmatched",
      },
      "replace"
    );
  };
  // The rows of the file or the columns before are not this one's.
  const counts = preview.isLoading ? null : (data?.counts ?? null);
  const taken = (counts?.matched ?? 0) + (counts?.office ?? 0);
  const columnsNow = mapping ?? data?.mapping;
  return (
    <Wizard
      title="Ceza ve geçiş dosyası yükle"
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel={
        taken > 0 ? `${taken.toLocaleString("tr")} kaydı al` : "Kaydet"
      }
      // A file whose every row is here already leaves nothing to lose.
      isDirty={
        sheet !== null &&
        (data === null || data.missing.length > 0 || taken > 0)
      }
      onCancel={back}
      onFinish={save}
      testId="charges-import"
      steps={[
        {
          id: "file",
          label: "Dosya",
          validate: () => (sheet === null ? "Önce dosyayı seçin." : null),
          render: () => (
            <FormGrid>
              <FormGridItem span={12}>
                <Field label="Dosyada ne var?">
                  {({ id }) => (
                    <ChipGroup<RoadFile>
                      id={id}
                      label="Dosyada ne var?"
                      options={[...FILES]}
                      value={file}
                      onChange={(next) => {
                        if (next === null) return;
                        setMapping(null);
                        setFile(next);
                      }}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <p>
                  {sheet === null
                    ? "Excel ya da CSV dosyası seçin. Plaka, tarih, saat ve tutar sütunları gerekir."
                    : `${sheet.fileName}: ${sheet.rows.length.toLocaleString("tr")} satır`}
                </p>
                <WriteButton
                  isWrite={false}
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={pick}
                >
                  {sheet === null ? "Dosya seç" : "Başka dosya seç"}
                </WriteButton>
              </FormGridItem>
            </FormGrid>
          ),
        },
        {
          id: "columns",
          label: "Sütun eşleme",
          reads: [preview],
          validate: () =>
            data !== null && data.missing.length > 0
              ? `Sütunu seçilmeyen alan var: ${data.missing.join(", ")}.`
              : null,
          render: () => (
            <>
              <p>Eşleme hatırlanır; sonraki dosyada hazır gelir.</p>
              <FormGrid>
                {(data?.fields ?? []).map(({ key, label, required }) => (
                  <FormGridItem key={key} span={6}>
                    <Field label={label} isRequired={required}>
                      {(props) => (
                        <Select<string>
                          {...props}
                          label={label}
                          options={[
                            { value: NONE, label: "Dosyada yok" },
                            ...(sheet?.headers ?? []).map((header, at) => ({
                              value: String(at),
                              label: header || `${String(at + 1)}. sütun`,
                            })),
                          ]}
                          value={String(columnsNow?.[key] ?? NONE)}
                          // Until a new file's own columns are found the ones shown are the last file's.
                          isDisabled={mapping === null && preview.isLoading}
                          onChange={(next) =>
                            setMapping({
                              ...columnsNow,
                              [key]: next === NONE ? null : Number(next),
                            })
                          }
                        />
                      )}
                    </Field>
                  </FormGridItem>
                ))}
              </FormGrid>
            </>
          ),
        },
        {
          id: "preview",
          label: "Önizleme",
          reads: [preview],
          validate: () => (taken === 0 ? "Alınacak kayıt yok." : null),
          render: () =>
            data === null || preview.isLoading ? (
              <p>{preview.error === null ? "Okunuyor…" : ""}</p>
            ) : (
              <>
                <p className="trip-row-actions" data-testid="import-counts">
                  {(Object.keys(STATES) as State[]).map((state) => (
                    <StatusBadge key={state} tone={STATES[state].tone}>
                      {`${STATES[state].label}: ${data.counts[state].toLocaleString("tr")}`}
                    </StatusBadge>
                  ))}
                </p>
                {data.counts.failed > 0 && (
                  <Alert tone="warning">
                    Alınmayan satırlar en üstte, nedenleriyle. Dosyada düzeltip
                    yeniden yükleyebilirsiniz; önce alınanlar ikinci kez
                    yazılmaz.
                  </Alert>
                )}
                {data.rows.length <
                  Object.values(data.counts).reduce(
                    (sum, count) => sum + count,
                    0
                  ) && (
                  <p>{`İlk ${String(data.rows.length)} satır gösteriliyor; alınacakların hepsi alınır.`}</p>
                )}
                <DataTable<Preview["rows"][number]>
                  label="Dosyanın satırları"
                  rows={[...data.rows]}
                  getRowKey={(row) => String(row.row)}
                  columns={readOnlyAs("log", [
                    {
                      key: "row",
                      label: "Satır",
                      render: (row) => String(row.row),
                    },
                    {
                      key: "plate",
                      label: "Plaka",
                      isAlwaysVisible: true,
                      render: (row) => row.plate || "–",
                    },
                    {
                      key: "at",
                      label: "Ne zaman",
                      render: (row) =>
                        row.at.includes("T")
                          ? wallText(row.at)
                          : (/^\d{4}-\d{2}-\d{2}$/u.test(row.at)
                              ? dayText(row.at)
                              : row.at) || "–",
                    },
                    {
                      key: "place",
                      isWrapped: true,
                      label: "Yer",
                      render: (row) => row.place || "–",
                    },
                    {
                      key: "state",
                      label: "Sonuç",
                      isAlwaysVisible: true,
                      render: (row) => (
                        <StatusBadge tone={STATES[row.state].tone}>
                          {row.renter || row.text || STATES[row.state].label}
                        </StatusBadge>
                      ),
                    },
                    {
                      key: "amount",
                      label: "Tutar",
                      isMoney: true,
                      isAlwaysVisible: true,
                      render: (row) => formatMoney(row.amount),
                    },
                  ])}
                />
              </>
            ),
        },
      ]}
    />
  );
};

export { ChargesImportPage };
