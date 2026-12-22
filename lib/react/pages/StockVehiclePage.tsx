import { formatDay, formatMoney, formatPct } from "@handijitcom/app-kit";
import {
  ContentCard,
  RecordPage,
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
  INTEREST_SOURCES,
  PURCHASE_DOCUMENTS,
  STOCK_OWNERSHIPS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Button,
  DataTable,
  formatPhone,
  FormGrid,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { InterestDialog, ReturnDialog } from "../dialogs/stock";
import {
  useLanding,
  nextStepOn,
  act,
  dayText,
  Fact,
  kmText,
  labelIn,
  moneyText,
  paperDay,
  useOpen,
  wallText,
} from "../kit";
import type { Named, Page } from "../kit";
import { NewDealDialog } from "../gallery/deal-dialogs";
import { WaitingFor } from "../gallery/wanted";
import { DamageTab } from "../parts/damage";
import { ExpenseDialog, ExpensesTab } from "../parts/expenses";
import { FilesTab, MissingPapers } from "../parts/files";
import type { Route } from "../routes";
import { stockBadge } from "./StockPage";
import type { StockRow } from "./StockPage";

type StockVehicle = StockRow & {
  readonly version: number;
  /** The vehicle's own card: its expenses and damage are kept by it. */
  readonly vehicle: string;
  readonly vin: string | null;
  readonly color: string | null;
  readonly inspection_on: string | null;
  readonly insurance_on: string | null;
  readonly casco_on: string | null;
  readonly ownership: string;
  readonly acquired_on: string;
  readonly left_on: string | null;
  readonly purchase_document: string | null;
  readonly seller: string | null;
  readonly seller_name: string | null;
  readonly consignor: string | null;
  readonly consignor_name: string | null;
  readonly consigned_until: string | null;
  readonly commission: number | null;
  readonly location: string | null;
  readonly equipment: string | null;
  readonly listing_no: string | null;
  readonly listing_text: string | null;
  readonly photo_folder: string | null;
};
/** `stock.summary`. */
type Summary = {
  readonly cost: number;
  readonly tiedCapital: number;
  readonly expenses: number;
  readonly profitAtList: number | null;
  readonly profitAtMin: number | null;
  readonly missingFile: readonly string[];
  readonly shares: readonly {
    readonly customer: string | null;
    readonly name: string | null;
    readonly share: number;
    readonly invested: number;
  }[];
};
type Interest = {
  readonly id: string;
  readonly at: string;
  readonly customer: string | null;
  readonly name: string;
  readonly phone: string | null;
  readonly source: string;
  readonly note: string;
};

const FORMS = {
  card: { title: "Araç bilgileri", fields: FORM_FIELDS.stockCard },
  trade: { title: "Alış ve sahiplik", fields: FORM_FIELDS.stockTrade },
  price: { title: "Fiyat", fields: FORM_FIELDS.stockPrice },
  shown: { title: "Tanıtım kartı bilgileri", fields: FORM_FIELDS.stockShown },
  listing: { title: "İlan", fields: FORM_FIELDS.stockListing },
} as const;

type Dialog =
  keyof typeof FORMS | "deal" | "expense" | "interest" | "return" | "remove";

/** Puts the listing's text on the clipboard. */
const copyText = async (text: string): Promise<void> => {
  await navigator.clipboard.writeText(text);
  toast.success("İlan metni kopyalandı.");
};

/** Stok araç: what it cost and leaves, its expenses, damage, who asked, its files and listing. */
const StockVehiclePage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const landing = useLanding();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [row, summary, deals] = await Promise.all([
      call<StockVehicle>("stock.vehicle:get", id),
      call<Summary>("stock.summary", { vehicle: id }),
      has("deals")
        ? call<Page<Named>>("deals.deal:list", {
            filters: {
              vehicle: [id],
              stage: ["deposit", "credit_pending", "notary"],
            },
            limit: 1,
          })
        : null,
    ]);
    return { row, summary, deal: deals?.rows[0]?.id ?? null };
  }, [id, round]);
  const row = load.data?.row ?? null;
  const summary = load.data?.summary ?? null;
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const copyListing = (): void =>
    void act(async () => {
      const { text } = await call<{ text: string }>("stock.listing.text", {
        vehicle: id,
      });
      await copyText(row?.listing_text ?? text);
    });
  const isHere = row?.status === "in_stock" || row?.status === "reserved";
  const isConsigned = row?.ownership === "consignment";
  const ask = (which: Dialog) => (): void => setDialog(which);
  const write = (which: Dialog, label: string) => ({
    id: which,
    label,
    isWrite: true,
    onSelect: ask(which),
  });
  const deal = row?.status === "reserved" ? (load.data?.deal ?? null) : null;
  const step = nextStepOn(
    tab,
    !has("deals")
      ? { label: "Masraf ekle", isWrite: true, onClick: ask("expense") }
      : deal !== null
        ? {
            label: "Satışı aç",
            isWrite: false,
            onClick: () => navigation.navigate({ view: "deal", id: deal }),
          }
        : { label: "Satış aç", isWrite: true, onClick: ask("deal") }
  );
  return (
    <>
      <RecordPage
        title={row?.plate ?? term("stockVehicle")}
        {...(row === null
          ? {}
          : {
              status: stockBadge(row),
              meta: [
                row.title,
                kmText(row.km),
                `${String(row.stock_days)}. gün`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("stockVehicle.plural"),
          onClick: () => navigation.navigate({ view: "stock" }),
        }}
        {...(isHere ? step.button : {})}
        actions={[
          ...(isHere
            ? [
                ...step.menu,
                ...(has("deals") ? [write("expense", "Masraf ekle")] : []),
                write("price", "Fiyatı değiştir"),
                write("card", "Araç bilgilerini düzenle"),
                write("trade", "Alış ve sahipliği düzenle"),
                write("interest", "İlgi kaydı ekle"),
              ]
            : []),
          {
            id: "price-card",
            label: "Taşıt tanıtım kartını yazdır",
            onSelect: () => void print({ output: "price-card", record: id }),
          },
          ...(isConsigned
            ? [
                {
                  id: "slip",
                  label: "Taşıt teslim belgesini yazdır",
                  onSelect: () =>
                    void print({ output: "consignment-slip", record: id }),
                },
              ]
            : []),
          {
            id: "label",
            label: "Plaka etiketi yazdır",
            onSelect: () => void print({ output: "plate-label", record: id }),
          },
          ...(isHere && isConsigned
            ? [write("return", "Sahibine geri ver")]
            : []),
          ...(row?.status === "in_stock"
            ? [{ ...write("remove", "Sil"), isDanger: true }]
            : []),
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "stock-vehicle", id, tab: next })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="stock-vehicle"
        tabs={[
          {
            id: "summary",
            label: "Özet ve kâr",
            frame: "cards",
            content:
              row === null || summary === null ? null : (
                <SummaryTab
                  row={row}
                  summary={summary}
                  onChanged={changed}
                  onCopy={copyListing}
                  onSpend={ask("expense")}
                  onGiveBack={ask("return")}
                />
              ),
          },
          {
            id: "expenses",
            label: "Masraflar",
            frame: "cards",
            content:
              row === null ? null : (
                <ExpensesTab
                  vehicle={row.vehicle}
                  round={round}
                  onAdd={ask("expense")}
                  onChanged={changed}
                />
              ),
          },
          {
            id: "damage",
            label: "Hasar ve boya",
            frame: "cards",
            content:
              row === null ? null : (
                <DamageTab
                  vehicle={row.vehicle}
                  round={round}
                  title="Hasar ve boya"
                  onChanged={changed}
                />
              ),
          },
          {
            id: "interests",
            label: "İlgilenenler",
            frame: "cards",
            content: (
              <>
                {has("wanted") && isHere && row !== null && (
                  <WaitingFor
                    vehicle={id}
                    about={{
                      title: row.title,
                      model_year: row.model_year,
                      km: row.km,
                      price: row.list_price,
                    }}
                  />
                )}
                <InterestsTab
                  vehicle={id}
                  round={round}
                  onAdd={ask("interest")}
                />
              </>
            ),
          },
          ...(has("attachments")
            ? [
                {
                  id: "files",
                  label: "Belgeler",
                  content: (
                    <FilesTab
                      type={TRIP_RECORD_TYPES.stockVehicle}
                      id={id}
                      onChange={load.reload}
                    />
                  ),
                },
              ]
            : []),
          {
            id: "listing",
            label: "İlan",
            frame: "cards",
            content:
              row === null ? null : (
                <ListingTab
                  row={row}
                  round={round}
                  isHere={isHere}
                  onEdit={ask("listing")}
                  onShown={ask("shown")}
                />
              ),
          },
        ]}
      />
      {row === null || dialog === null ? null : dialog === "expense" ? (
        <ExpenseDialog
          vehicle={row.vehicle}
          plate={row.plate}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "deal" ? (
        <NewDealDialog
          start={{
            vehicle: {
              id,
              name: `${row.plate} · ${row.title}`,
              price: row.list_price,
            },
          }}
          onClose={close}
          onSaved={(saved) =>
            landing.navigate({ view: "deal", id: saved, isNew: true })
          }
        />
      ) : dialog === "interest" ? (
        <InterestDialog vehicle={row} onClose={close} onSaved={changed} />
      ) : dialog === "return" ? (
        <ReturnDialog vehicle={row} onClose={close} onSaved={changed} />
      ) : dialog === "remove" ? (
        <AskFirst
          title={`${row.plate} stoktan silinsin mi?`}
          description="Yanlış girilen araç içindir. Alış borcu satanın hesabından düşer; masrafı olan araç silinmez."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            await call("stock.vehicle:remove", { id, version: row.version });
            landing.navigate({ view: "stock" });
            toast.success(`${row.plate} silindi.`);
          }}
        />
      ) : (
        <ProgramRecordDialog
          record="stock_vehicle"
          row={row}
          fields={FORMS[dialog].fields}
          title={`${FORMS[dialog].title} · ${row.plate}`}
          onClose={close}
          onSaved={changed}
        />
      )}
    </>
  );
};

/** Özet ve kâr: what it cost so far, what is left at each price, whose it is. */
const SummaryTab = ({
  row,
  summary,
  onChanged,
  onCopy,
  onSpend,
  onGiveBack,
}: {
  readonly row: StockVehicle;
  readonly summary: Summary;
  readonly onChanged: () => void;
  readonly onCopy: () => void;
  readonly onSpend: () => void;
  readonly onGiveBack: () => void;
}): ReactElement => {
  const open = useOpen();
  const isConsigned = row.ownership === "consignment";
  const isHere = row.status === "in_stock" || row.status === "reserved";
  /** What is done to a vehicle on the lot, in the card it is about. */
  const action = (label: string, onClick: () => void) => ({
    actions: (
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.XSMALL}
        onClick={onClick}
      >
        {label}
      </WriteButton>
    ),
  });
  const bought = summary.cost - summary.expenses;
  const left = (label: string, amount: number | null) =>
    amount === null
      ? []
      : [
          {
            term: label,
            description: formatMoney(amount as never),
            isTotal: true,
          },
        ];
  return (
    <>
      {summary.missingFile.length > 0 && (
        <MissingPapers
          title="Belgesi eksik"
          id={row.id}
          missing={summary.missingFile}
          onAdded={onChanged}
        />
      )}
      <ContentCard
        title="Maliyet ve kâr"
        testId="stock-figures"
        {...(isHere ? action("Masraf ekle", onSpend) : {})}
      >
        <TotalsList
          items={[
            {
              term: isConsigned ? "Sahibine ödenecek" : "Alış fiyatı",
              description: formatMoney(bought as never),
            },
            {
              term: "Masraflar (KDV hariç)",
              description: formatMoney(summary.expenses as never),
            },
            {
              term: "Güncel maliyet",
              description: formatMoney(summary.cost as never),
              isTotal: true,
            },
            {
              term: "Bağlı para",
              description: formatMoney(summary.tiedCapital as never),
            },
            {
              term: "Liste fiyatı",
              description: moneyText(row.list_price) ?? "Yazılmadı",
            },
            ...left("Liste fiyatında kalan", summary.profitAtList),
            ...left("En düşük fiyatta kalan", summary.profitAtMin),
          ]}
        />
      </ContentCard>
      {isHere && (
        <ContentCard
          title="İlan"
          actions={
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={onCopy}
            >
              İlan metnini kopyala
            </Button>
          }
        >
          <FormGrid>
            <Fact label="İlan no">{row.listing_no}</Fact>
            <Fact label="Metin" span={6}>
              {row.listing_text === null
                ? "Aracın bilgilerinden hazırlanır"
                : "Sizin yazdığınız metin"}
            </Fact>
          </FormGrid>
        </ContentCard>
      )}
      {summary.shares.length > 0 && (
        <TableCard title="Ortaklar">
          <DataTable
            label="Ortaklar"
            rows={summary.shares}
            getRowKey={(share) => share.customer ?? "own"}
            columns={[
              {
                key: "name",
                label: "Ortak",
                isAlwaysVisible: true,
                render: (share) => (
                  <Reference
                    text={share.name ?? "Bizim payımız"}
                    onOpen={open("customer", share.customer)}
                  />
                ),
              },
              {
                key: "share",
                label: "Pay",
                isNumeric: true,
                render: (share) => formatPct(share.share as never),
              },
              {
                key: "invested",
                label: "Koyduğu para",
                isMoney: true,
                render: (share) =>
                  share.invested === 0
                    ? "–"
                    : formatMoney(share.invested as never),
              },
            ]}
          />
        </TableCard>
      )}
      <ContentCard
        title="Alış ve araç"
        {...(isHere && isConsigned
          ? action("Sahibine geri ver", onGiveBack)
          : {})}
      >
        <FormGrid>
          <Fact label="Sahiplik">
            {labelIn(STOCK_OWNERSHIPS, row.ownership)}
          </Fact>
          <Fact label="Geliş günü">{formatDay(row.acquired_on)}</Fact>
          <Fact label="Çıkış günü">{dayText(row.left_on)}</Fact>
          {isConsigned ? (
            <>
              <Fact label="Aracın sahibi">
                <Reference
                  text={row.consignor_name}
                  onOpen={open("customer", row.consignor)}
                />
              </Fact>
              <Fact label="Komisyon">
                {row.commission === null
                  ? null
                  : formatPct(row.commission as never)}
              </Fact>
              <Fact label="Bizde kalacağı son gün">
                {dayText(row.consigned_until)}
              </Fact>
            </>
          ) : (
            <>
              <Fact label="Satan">
                {row.seller === null ? null : (
                  <Reference
                    text={row.seller_name}
                    onOpen={open("customer", row.seller)}
                  />
                )}
              </Fact>
              <Fact label="Alış belgesi">
                {labelIn(PURCHASE_DOCUMENTS, row.purchase_document)}
              </Fact>
            </>
          )}
          <Fact label="Şasi no">{row.vin}</Fact>
          <Fact label="Renk">{row.color}</Fact>
          <Fact label="Muayene">{paperDay(row.inspection_on)}</Fact>
          <Fact label="Trafik sigortası">{paperDay(row.insurance_on)}</Fact>
          <Fact label="Kasko">{paperDay(row.casco_on)}</Fact>
          <Fact label="Sergi yeri">{row.location}</Fact>
          <Fact label="Donanım" span={12}>
            {row.equipment}
          </Fact>
        </FormGrid>
      </ContentCard>
    </>
  );
};

/** İlgilenenler: who asked, the newest first. */
const InterestsTab = ({
  vehicle,
  round,
  onAdd,
}: {
  readonly vehicle: string;
  readonly round: number;
  readonly onAdd: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const open = useOpen();
  const list = useLoad(
    () => call<readonly Interest[]>("stock.interest.list", { vehicle }),
    [vehicle, round]
  );
  return (
    <TableCard
      title="İlgilenenler"
      toolbar={
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={onAdd}
        >
          İlgi kaydı ekle
        </WriteButton>
      }
    >
      <DataTable<Interest>
        label="İlgilenenler"
        rows={list.data ?? []}
        getRowKey={(row) => row.id}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        emptyMessage="Bu aracı henüz soran olmadı."
        columns={[
          {
            key: "at",
            label: "Zaman",
            isAlwaysVisible: true,
            render: (row) => wallText(row.at),
          },
          {
            key: "name",
            label: "Kim",
            render: (row) => (
              <Reference
                text={row.name === "" ? "Adı yazılmadı" : row.name}
                onOpen={open("customer", row.customer)}
              />
            ),
          },
          {
            key: "phone",
            label: "Telefon",
            render: (row) => (row.phone ? formatPhone(row.phone) : "–"),
          },
          {
            key: "source",
            label: "Nereden",
            render: (row) => labelIn(INTEREST_SOURCES, row.source) ?? "–",
          },
          {
            key: "note",
            label: "Not",
            render: (row) => (row.note === "" ? "–" : row.note),
          },
        ]}
      />
    </TableCard>
  );
};

/** İlan: the text to copy to the listing site, made from the card or written by the user. */
const ListingTab = ({
  row,
  round,
  isHere,
  onEdit,
  onShown,
}: {
  readonly row: StockVehicle;
  readonly round: number;
  readonly isHere: boolean;
  readonly onEdit: () => void;
  readonly onShown: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const listing = useLoad(
    () => call<{ text: string }>("stock.listing.text", { vehicle: row.id }),
    [row.id, round]
  );
  const text = row.listing_text ?? listing.data?.text ?? "";
  return (
    <>
      <ContentCard
        title="İlan metni"
        actions={
          <>
            {isHere && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                onClick={onEdit}
              >
                Kendim yazayım
              </WriteButton>
            )}
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              disabled={text === ""}
              onClick={() => void act(() => copyText(text))}
            >
              Kopyala
            </Button>
          </>
        }
        testId="listing"
      >
        <p className="trip-listing">{text}</p>
      </ContentCard>
      <ContentCard
        title="İlan ve tanıtım kartı"
        {...(isHere
          ? {
              actions: (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  onClick={onShown}
                >
                  Tanıtım kartı bilgileri
                </WriteButton>
              ),
            }
          : {})}
      >
        <FormGrid>
          <Fact label="İlan no">{row.listing_no}</Fact>
          <Fact label="Fotoğraf klasörü" span={6}>
            {row.photo_folder}
          </Fact>
        </FormGrid>
      </ContentCard>
    </>
  );
};

export { StockVehiclePage };
