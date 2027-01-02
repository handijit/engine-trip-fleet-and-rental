import {
  ContentCard,
  Reference,
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  PhoneWithMessage,
  useEngine,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import {
  CHARGE_KINDS,
  CHARGE_STATE_TONES,
  CHARGE_STATES,
  COVER_KINDS,
  DEPOSIT_KIND_OPTIONS,
  DEPOSIT_STATE_TONES,
  DEPOSIT_STATES,
  DRIVER_ROLES,
  FUEL_POLICIES,
  ID_KINDS,
  NOTICE_KINDS,
  RENTAL_KINDS,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import {
  Alert,
  DataTable,
  FormGrid,
  formatDate,
  formatDateTime,
  formatMoney,
  StatusBadge,
  Timeline,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { textCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  act,
  dayText,
  Fact,
  kmText,
  labelIn,
  moneyText,
  saveCell,
  TextField,
  useOpen,
  wallText,
} from "../kit";
import { discountLines } from "../parts/discount";
import { FilesTab } from "../parts/files";
import { SignDialog } from "./handover";
import { fuelText } from "./look";
import type { Line, Rental, RentalDeposit, Slip } from "./types";
import { readOnlyAs } from "../parts/record-table";

type TabProps = {
  readonly rental: Rental;
};
type ChangingTab = TabProps & {
  /** Something of the rental changed: the page reads it again. */
  readonly onChanged: () => void;
};

/** "Günde 300 km, fazlası 5,00 TL". */
const kmLimitText = ({ extraKmPrice, kmLimit, kmLimitMode }: Rental): string =>
  kmLimitMode === "unlimited"
    ? "Sınırsız"
    : [
        `${kmLimitMode === "daily" ? "Günde" : "Toplam"} ${kmText(kmLimit) as string}`,
        extraKmPrice === null
          ? null
          : `fazlası ${formatMoney(Math.round(extraKmPrice / 100))}`,
      ]
        .filter(Boolean)
        .join(", ");

/** Özet: when and where, the vehicle, the price, the cover. */
const SummaryTab = ({
  rental,
  onWrite,
  onExtend,
}: TabProps & {
  readonly onWrite: () => void;
  readonly onExtend: () => void;
}): ReactElement => {
  const open = useOpen();
  const line = rental.lines.at(-1) as Line;
  const { customer, price } = rental;
  return (
    <>
      {customer.isRisky && (
        <Alert tone="danger">
          {`${customer.name} riskli işaretli${customer.riskReason ? `: ${customer.riskReason}` : "."}`}
        </Alert>
      )}
      {rental.isLate && (
        <Alert tone="danger">
          {`Araç ${wallText(rental.endsAt)} dönecekti; gelmedi. Süreyi uzatın ya da iade alın.`}
        </Alert>
      )}
      <ContentCard
        title="Kiralama"
        {...(rental.status === "open"
          ? {
              // The renter who calls to keep the vehicle longer is asked for nothing else.
              actions: (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  onClick={onExtend}
                >
                  Uzat
                </WriteButton>
              ),
            }
          : {})}
      >
        <FormGrid>
          <Fact label="Kiracı">
            <Reference
              text={customer.name}
              onOpen={open("customer", customer.id)}
            />
          </Fact>
          <Fact label="Telefon">
            {customer.phone === null ? null : (
              <PhoneWithMessage phone={customer.phone} onWrite={onWrite} />
            )}
          </Fact>
          <Fact label="Tür">
            {`${labelIn(RENTAL_KINDS, rental.kind) ?? ""}, ${rental.isConsumer ? "tüketici" : "ticari"}`}
          </Fact>
          <Fact label="Araç">
            <Reference
              text={`${line.plate} · ${line.title}`}
              onOpen={open("vehicle", line.vehicle)}
            />
          </Fact>
          <Fact label="Alış">
            {[wallText(rental.startsAt), rental.pickupPlace]
              .filter(Boolean)
              .join(" · ")}
          </Fact>
          <Fact label="Dönüş">
            {[wallText(rental.endsAt), rental.returnPlace]
              .filter(Boolean)
              .join(" · ")}
          </Fact>
          <Fact label="Km sınırı">{kmLimitText(rental)}</Fact>
          <Fact label="Yakıt">{labelIn(FUEL_POLICIES, rental.fuelPolicy)}</Fact>
          <Fact label="Güvence">
            {[
              labelIn(COVER_KINDS, rental.coverKind),
              rental.coverDeductible > 0
                ? `muafiyet ${formatMoney(rental.coverDeductible)}`
                : null,
              rental.personalAccident ? "ferdi kaza var" : null,
            ]
              .filter(Boolean)
              .join(", ")}
          </Fact>
          {rental.reservation !== null && (
            <Fact label="Rezervasyon">
              <Reference
                text={rental.reservation.code}
                onOpen={open("reservation", rental.reservation.id)}
              />
            </Fact>
          )}
          {rental.specialTerms !== "" && (
            <Fact label="Özel şartlar" span={12}>
              <span className="trip-listing">{rental.specialTerms}</span>
            </Fact>
          )}
        </FormGrid>
      </ContentCard>
      <ContentCard title="Bedel">
        <TotalsList
          items={[
            {
              term:
                rental.kind === "long_term"
                  ? "Aylık kira"
                  : `Kira (${String(price.days)} gün${price.tier === "" ? "" : `, ${price.tier}`})`,
              description: formatMoney(price.rental),
            },
            ...price.extras.map(({ amount, name, qty }) => ({
              term: qty > 1 ? `${name} × ${String(qty)}` : name,
              description: formatMoney(amount),
            })),
            ...(rental.isPriceManual
              ? [
                  {
                    term: `Fiyat değişikliği: ${rental.manualReason}`,
                    description: formatMoney(
                      rental.gross -
                        price.rental -
                        price.extras.reduce(
                          (sum, { amount }) => sum + amount,
                          0
                        )
                    ),
                  },
                ]
              : []),
            ...discountLines(
              rental.total,
              { discount: rental.discount, amount: rental.discountAmount },
              rental.cutAmount
            ),
            {
              term: "Toplam (KDV dahil)",
              description: formatMoney(rental.total),
              isTotal: true,
            },
          ]}
        />
      </ContentCard>
    </>
  );
};

/** Sürücüler: who may drive, as the contract writes them. */
const DriversTab = ({ rental }: TabProps): ReactElement => {
  const open = useOpen();
  return (
    <TableCard>
      <DataTable<Rental["drivers"][number]>
        label="Sürücüler"
        rows={[...rental.drivers]}
        getRowKey={(row) => row.id}
        columns={readOnlyAs("final", [
          {
            key: "name",
            label: "Ad soyad",
            isAlwaysVisible: true,
            render: (row) => (
              <Reference
                text={row.name}
                onOpen={open("customer", row.customer)}
              />
            ),
          },
          {
            key: "role",
            label: "Görevi",
            render: (row) => labelIn(DRIVER_ROLES, row.role),
          },
          {
            key: "id",
            label: "Kimlik",
            render: (row) =>
              `${row.id_no} (${[labelIn(ID_KINDS, row.id_kind), row.passport_country].filter(Boolean).join(", ")})`,
          },
          {
            key: "birth",
            label: "Doğum",
            render: (row) => dayText(row.birth_on),
          },
          {
            key: "licence",
            label: "Ehliyet",
            isAlwaysVisible: true,
            render: (row) =>
              `${row.licence_class}, no ${row.licence_no}, ${dayText(row.licence_issued_on) as string}`,
          },
          {
            key: "override",
            label: "Not",
            render: (row) =>
              row.override_reason === ""
                ? "–"
                : `Şartı tutmuyor: ${row.override_reason}`,
          },
        ])}
      />
    </TableCard>
  );
};

/** Teslim ve iade: each vehicle as it was given and as it came, with its slips. */
const HandoverTab = ({ rental, onChanged }: ChangingTab): ReactElement => {
  const { call, print } = useEngine();
  const [signing, setSigning] = useState<{
    slip: Slip;
    kind: "in" | "out";
  } | null>(null);
  const takeBack = ({ id: handover }: Slip): Promise<void> =>
    act(async () => {
      await call("rental.handover.ungive", { handover });
      toast.success("Belge verilmedi sayıldı.");
      onChanged();
    });
  const card = (line: Line, kind: "in" | "out"): ReactElement | null => {
    const slip = line[kind];
    if (slip === null) return null;
    const lacking = slip.checklist
      .filter(({ isThere }) => !isThere)
      .map(({ name }) => name);
    return (
      <ContentCard
        key={slip.id}
        title={`${line.plate}: ${kind === "out" ? "teslim" : "iade"}`}
        actions={
          <>
            <WriteButton
              isWrite={false}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                print({ output: "handover-slip", record: slip.id })
              }
            >
              {kind === "out"
                ? "Teslim belgesini yazdır"
                : "İade belgesini yazdır"}
            </WriteButton>
            {(slip.givenAs === "" || !slip.isSigned) && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => {
                  if (slip.givenAs !== "") return takeBack(slip);
                  setSigning({ slip, kind });
                  return undefined;
                }}
              >
                {slip.givenAs !== ""
                  ? "Verilmedi say"
                  : slip.isSigned
                    ? "Nüshasını ver"
                    : "İmzalat"}
              </WriteButton>
            )}
          </>
        }
      >
        <FormGrid>
          <Fact label="Ne zaman">{wallText(slip.at)}</Fact>
          <Fact label="Km">{kmText(slip.km)}</Fact>
          <Fact label="Yakıt">{fuelText(slip.fuel)}</Fact>
          <Fact label="Kiracının nüshası">
            {slip.givenAs === "" ? (
              <StatusBadge tone="warning">Bekliyor</StatusBadge>
            ) : (
              <StatusBadge tone="success">
                {slip.givenAs === "paper"
                  ? "Basılı verildi"
                  : "Elektronik verildi"}
              </StatusBadge>
            )}
          </Fact>
          {slip.isSigned && <Fact label="İmza">Ekranda imzalandı</Fact>}
          <Fact label="Eksik">
            {lacking.length === 0 ? "Yok" : lacking.join(", ")}
          </Fact>
          {kind === "in" && (
            <Fact label="Temizlik">{slip.isClean ? "Temiz" : "Kirli"}</Fact>
          )}
          {slip.note !== "" && (
            <Fact label="Not" span={12}>
              {slip.note}
            </Fact>
          )}
        </FormGrid>
        <FilesTab
          type={TRIP_RECORD_TYPES.handover}
          id={slip.id}
          title="Fotoğraf ve belgeler"
        />
      </ContentCard>
    );
  };
  const cards = rental.lines.flatMap((line) =>
    [card(line, "out"), card(line, "in")].filter((each) => each !== null)
  );
  return (
    <>
      {cards.length === 0 ? (
        <ContentCard title="Teslim ve iade">
          <p>Araç henüz teslim edilmedi.</p>
        </ContentCard>
      ) : (
        cards
      )}
      {signing !== null && (
        <SignDialog
          {...signing}
          onClose={() => setSigning(null)}
          onDone={() => {
            setSigning(null);
            onChanged();
          }}
        />
      )}
    </>
  );
};

/** Hesap: what the rental is owed for, what is held for it and its invoices. */
const AccountTab = ({
  rental,
  onCut,
  onGiveBack,
  onUndo,
}: TabProps & {
  readonly onCut: (deposit: RentalDeposit) => void;
  readonly onGiveBack: (deposit: RentalDeposit) => void;
  /** Takes the last thing done to a deposit back. */
  readonly onUndo: (deposit: RentalDeposit) => void;
}): ReactElement => {
  const open = useOpen();
  const { charges, invoices, money, months } = rental;
  return (
    <>
      <ContentCard title="Durum">
        <TotalsList
          items={[
            ...discountLines(
              rental.total,
              { discount: rental.discount, amount: rental.discountAmount },
              rental.cutAmount
            ),
            {
              term: rental.kind === "long_term" ? "Aylık bedel" : "Kira",
              description: formatMoney(rental.total),
            },
            // Of a long rental the months written until today.
            ...(rental.kind === "long_term" && rental.status !== "draft"
              ? [
                  {
                    term: "Yazılan aylar",
                    description: formatMoney(money.own.total - money.charges),
                  },
                ]
              : []),
            ...(money.charges > 0
              ? [{ term: "Farklar", description: formatMoney(money.charges) }]
              : []),
            { term: "Ödenen", description: formatMoney(money.own.paid) },
            money.own.back > 0
              ? {
                  term: "Geri verilecek",
                  description: formatMoney(money.own.back),
                  isTotal: true,
                }
              : {
                  term: "Kalan",
                  description: formatMoney(money.own.left),
                  isTotal: true,
                },
            ...(money.older > 0
              ? [
                  {
                    term: "Müşterinin başka borcu",
                    description: formatMoney(money.older),
                  },
                ]
              : []),
            {
              term: "Tutulan teminat",
              description: money.held === 0 ? "Yok" : formatMoney(money.held),
            },
          ]}
        />
      </ContentCard>
      {months.length > 0 && (
        <TableCard title="Aylar">
          <DataTable<Rental["months"][number]>
            label="Aylar"
            rows={[...months]}
            getRowKey={(row) => row.id}
            columns={readOnlyAs("computed", [
              {
                key: "month",
                label: "Dönem",
                isAlwaysVisible: true,
                render: (row) =>
                  `${formatDate(row.from)} – ${formatDate(row.to)}`,
              },
              {
                key: "due",
                label: "Son gün",
                render: (row) => formatDate(row.dueOn),
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              {
                key: "open",
                label: "Borç",
                isMoney: true,
                isAlwaysVisible: true,
                render: (row) =>
                  row.open === 0 ? "Ödendi" : formatMoney(row.open),
              },
            ])}
          />
        </TableCard>
      )}
      {charges.length > 0 && (
        <TableCard title="Yansıtılanlar">
          <DataTable<Rental["charges"][number]>
            label="Yansıtılanlar"
            rows={[...charges]}
            getRowKey={(row) => row.id}
            columns={readOnlyAs("final", [
              {
                key: "kind",
                label: "Tür",
                isAlwaysVisible: true,
                render: (row) => labelIn(CHARGE_KINDS, row.kind),
              },
              {
                key: "at",
                label: "Ne zaman",
                render: (row) => wallText(row.occurredAt),
              },
              {
                key: "note",
                isWrapped: true,
                label: "Açıklama",
                render: (row) => row.note || "–",
              },
              {
                key: "state",
                label: "Durum",
                render: (row) => {
                  const state =
                    row.status === "charged" && row.open === 0
                      ? "collected"
                      : row.status;
                  return (
                    <StatusBadge tone={CHARGE_STATE_TONES[state] ?? "neutral"}>
                      {labelIn(CHARGE_STATES, state)}
                    </StatusBadge>
                  );
                },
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
        </TableCard>
      )}
      {money.deposits.length > 0 && (
        <TableCard title="Teminatlar">
          <DataTable<RentalDeposit>
            label="Teminatlar"
            rows={[...money.deposits]}
            getRowKey={(row) => row.id}
            columns={readOnlyAs("final", [
              {
                key: "taken",
                label: "Alındı",
                render: (row) => dayText(row.taken_on),
              },
              {
                key: "kind",
                label: "Nasıl",
                isAlwaysVisible: true,
                render: (row) =>
                  labelIn(DEPOSIT_KIND_OPTIONS, row.deposit_kind),
              },
              {
                key: "state",
                label: "Durum",
                isAlwaysVisible: true,
                render: (row) => (
                  <StatusBadge
                    tone={DEPOSIT_STATE_TONES[row.state] ?? "neutral"}
                  >
                    {labelIn(DEPOSIT_STATES, row.state)}
                  </StatusBadge>
                ),
              },
              {
                key: "until",
                label: "Provizyon bitişi",
                render: (row) => dayText(row.hold_expires_on) ?? "–",
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              {
                key: "left",
                label: "Kalan",
                isMoney: true,
                render: (row) => moneyText(row.left),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isAlwaysVisible: true,
                render: (row) => (
                  <span className="trip-row-actions">
                    {row.left > 0 &&
                      ["held", "expiring", "partly_captured"].includes(
                        row.state
                      ) && (
                        <>
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            size={UISize.XSMALL}
                            onClick={() => onCut(row)}
                          >
                            Kes
                          </WriteButton>
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            size={UISize.XSMALL}
                            onClick={() => onGiveBack(row)}
                          >
                            {row.deposit_kind === "card_hold"
                              ? "Serbest bırak"
                              : "İade et"}
                          </WriteButton>
                        </>
                      )}
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.XSMALL}
                      onClick={() => onUndo(row)}
                    >
                      Geri al
                    </WriteButton>
                  </span>
                ),
              },
            ])}
          />
        </TableCard>
      )}
      <TableCard title="Faturalar">
        <DataTable<Rental["invoices"][number]>
          label="Faturalar"
          rows={[...invoices]}
          getRowKey={(row) => row.id}
          emptyMessage="Taslak, farklar kapatılınca kendiliğinden hazırlanır."
          columns={readOnlyAs("final", [
            {
              key: "number",
              label: "Fatura no",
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
              render: (row) => formatDate(row.date),
            },
            {
              key: "amount",
              label: "Tutar",
              isMoney: true,
              isAlwaysVisible: true,
              render: (row) => formatMoney(row.payable),
            },
          ])}
        />
      </TableCard>
    </>
  );
};

/** Bildirildi yaz: the user wrote it into the police's system themselves. */
const NoticeDialog = ({
  notices,
  onClose,
  onDone,
}: {
  readonly notices: readonly string[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [reference, setReference] = useState("");
  const save = useFormSave(["reference"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Bildirildi olarak yaz"
      description="Bildirimi kendi KABİS ekranınızdan yaptıktan sonra işaretleyin; program bildirim göndermez."
      submitLabel="Bildirildi"
      isSubmitting={save.isSaving}
      isDirty={reference !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("rental.notice.markManual", { notices, reference })
        );
        if (!isDone) return;
        toast.success("Bildirildi olarak yazıldı.");
        onDone();
      }}
      size="compact"
      testId="notice-dialog"
    >
      <TextField
        label="Takip no"
        value={reference}
        error={save.fieldError("reference")}
        hint="Varsa yazın."
        onChange={setReference}
      />
    </WriteFormDialog>
  );
};

/** Bildirim: what must be told to the police, its text to copy and what is done. */
const NoticeTab = ({ rental, onChanged }: ChangingTab): ReactElement => {
  const { call } = useEngine();
  const [marking, setMarking] = useState<readonly string[] | null>(null);
  const pending = rental.notices.filter(({ status }) => status === "pending");
  return (
    <>
      <TableCard
        toolbar={
          pending.length > 1 ? (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => setMarking(pending.map(({ id }) => id))}
            >
              Hepsini bildirildi yaz
            </WriteButton>
          ) : undefined
        }
      >
        <DataTable<Rental["notices"][number]>
          label="Kiralama bildirimleri"
          rows={[...rental.notices]}
          getRowKey={(row) => row.id}
          emptyMessage="Araç teslim edilince bildirim burada hazırlanır."
          columns={[
            {
              key: "kind",
              label: "Bildirim",
              isAlwaysVisible: true,
              render: (row) => labelIn(NOTICE_KINDS, row.kind),
            },
            {
              key: "status",
              label: "Durum",
              isAlwaysVisible: true,
              render: (row) =>
                row.status === "pending" ? (
                  <StatusBadge tone="warning">Bekliyor</StatusBadge>
                ) : (
                  <StatusBadge tone="success">Bildirildi</StatusBadge>
                ),
            },
            {
              key: "done",
              label: "Ne zaman",
              render: (row) =>
                row.doneAt === null ? "–" : formatDateTime(row.doneAt),
            },
            {
              key: "reference",
              label: "Takip no",
              render: (row) => row.reference || "–",
              edit: textCell<Rental["notices"][number]>({
                maxLength: 60,
                canEdit: ({ status }) => status !== "pending",
                value: (row) => row.reference,
                onSave: (row, reference) =>
                  saveCell(async () => {
                    await call("rental.notice.reference", {
                      notice: row.id,
                      reference,
                    });
                    onChanged();
                  }),
              }),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isAlwaysVisible: true,
              render: (row) => (
                <span className="trip-row-actions">
                  <WriteButton
                    isWrite={false}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    onClick={() =>
                      act(async () => {
                        const { text } = await call<{ text: string }>(
                          "rental.notice.text",
                          { notice: row.id }
                        );
                        await navigator.clipboard.writeText(text);
                        toast.success("Bildirim bilgileri kopyalandı.");
                      })
                    }
                  >
                    Bilgileri kopyala
                  </WriteButton>
                  {row.status === "pending" && (
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.XSMALL}
                      onClick={() => setMarking([row.id])}
                    >
                      Bildirildi yaz
                    </WriteButton>
                  )}
                </span>
              ),
            },
          ]}
        />
      </TableCard>
      {marking !== null && (
        <NoticeDialog
          notices={marking}
          onClose={() => setMarking(null)}
          onDone={() => {
            setMarking(null);
            onChanged();
          }}
        />
      )}
    </>
  );
};

/** Geçmiş: what happened to the rental, the last on top. */
const HistoryTab = ({ rental }: TabProps): ReactElement => {
  const events = [
    ...rental.lines.flatMap(({ id, plate, out, in: back, swapReason }) => [
      ...(out === null
        ? []
        : [
            {
              id: `${id}:out`,
              at: out.at,
              title:
                swapReason === ""
                  ? `${plate} teslim edildi`
                  : `${plate} değişen aracın yerine verildi`,
              text: [kmText(out.km), swapReason].filter(Boolean).join(" · "),
            },
          ]),
      ...(back === null
        ? []
        : [
            {
              id: `${id}:in`,
              at: back.at,
              title: `${plate} iade alındı`,
              text: kmText(back.km) ?? "",
            },
          ]),
    ]),
    ...rental.money.deposits.map((deposit) => ({
      id: deposit.id,
      at: `${deposit.taken_on}T00:00`,
      title: "Teminat alındı",
      text: formatMoney(deposit.amount),
    })),
    ...rental.charges.map((charge) => ({
      id: charge.id,
      at: charge.occurredAt,
      title: labelIn(CHARGE_KINDS, charge.kind) ?? "",
      text: [formatMoney(charge.amount), charge.note]
        .filter(Boolean)
        .join(" · "),
    })),
    ...rental.invoices
      .filter(({ isFinal }) => isFinal)
      .map((invoice) => ({
        id: invoice.id,
        at: `${invoice.date}T00:00`,
        title: `Fatura kesildi: ${invoice.number ?? ""}`,
        text: formatMoney(invoice.payable),
      })),
  ].sort((one, other) => (one.at < other.at ? 1 : -1));
  return events.length === 0 ? (
    <p>Henüz bir şey olmadı.</p>
  ) : (
    <Timeline
      label="Kiralamanın geçmişi"
      events={events.map(({ id, at, title, text }) => ({
        id,
        title,
        description: text,
        time: at.endsWith("T00:00")
          ? formatDate(at.slice(0, 10))
          : wallText(at),
        status: "done" as const,
      }))}
    />
  );
};

export {
  AccountTab,
  DriversTab,
  HandoverTab,
  HistoryTab,
  NoticeTab,
  SummaryTab,
};
