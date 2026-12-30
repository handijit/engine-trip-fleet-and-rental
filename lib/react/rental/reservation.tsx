import { formatDay } from "@handijitcom/app-kit";
import {
  ContentCard,
  RecordPage,
  Reference,
  useNavigation,
  useTabTitle,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import {
  PhoneWithMessage,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  CHANNELS,
  FORM_FIELDS,
  RESERVATION_STATUS_TONES,
  RESERVATION_STATUSES,
  TRIP_RECORD_TYPES,
} from "@handijitcom/engine-trip-fleet-and-rental";
import { FormGrid, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor, PayDialog } from "../dialogs/collect";
import { AskFirst } from "../dialogs/confirm";
import { DiscountDialog } from "../dialogs/discount";
import { EndingDialog } from "../dialogs/ending";
import { Message } from "../dialogs/message";
import type { MessageTo } from "../dialogs/message";
import {
  amountMeta,
  useLanding,
  act,
  Fact,
  labelIn,
  moneyText,
  NO_CASH,
  useOpen,
  wallText,
} from "../kit";
import { discountLines, discountOfRow } from "../parts/discount";
import type { DiscountCells } from "../parts/discount";
import { useAsked } from "../parts/reads";
import type { Route } from "../routes";
import { ReservationDialog } from "./ask";

type Reservation = Readonly<Record<string, unknown>> &
  DiscountCells & {
    readonly id: string;
    readonly version: number;
    readonly code: string;
    readonly contact_name: string;
    readonly phone: string;
    readonly customer: string | null;
    readonly contact_id_no: string | null;
    readonly contact_email: string | null;
    readonly additional_driver: string | null;
    readonly vehicle: string | null;
    readonly vehicle_name: string | null;
    readonly pickup_at: string;
    readonly return_at: string;
    readonly pickup_place: string | null;
    readonly return_place: string | null;
    readonly channel: string;
    readonly status: string;
    readonly quoted_total: number | null;
    readonly paid: number;
    readonly left: number | null;
    readonly note: string | null;
    readonly contract: string | null;
    readonly cancel_reason: string | null;
    readonly is_open: boolean;
  };
/** `rental.reservation.ending`. */
type Ending = {
  readonly paid: number;
  readonly cancel: number;
  readonly noShow: number;
  readonly heldUntil: string | null;
};

/** What is written to a renter about a reservation. */
const reservationMessage = (
  row: Pick<
    Reservation,
    | "contact_name"
    | "phone"
    | "pickup_at"
    | "pickup_place"
    | "return_at"
    | "vehicle_name"
  >
): MessageTo => ({
  name: row.contact_name,
  phone: row.phone,
  asks: [
    {
      kind: "reservation",
      values: {
        araç: row.vehicle_name,
        alış: wallText(row.pickup_at),
        dönüş: wallText(row.return_at),
        yer: row.pickup_place,
      },
    },
  ],
});

/** İptal et / Gelmedi: why, and what may be kept of what was paid. */
const EndDialog = ({
  reservation,
  kind,
  onClose,
  onDone,
}: {
  readonly reservation: Reservation;
  readonly kind: "cancel" | "noShow";
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ending = useLoad(
    () =>
      call<Ending>("rental.reservation.ending", {
        reservation: reservation.id,
      }),
    [reservation.id]
  );
  const isCancel = kind === "cancel";
  const most = ending.data?.[kind] ?? 0;
  return (
    <EndingDialog
      title={`${isCancel ? "Rezervasyonu iptal et" : "Gelmedi"} · ${reservation.contact_name}`}
      submitLabel={isCancel ? "İptal et" : "Gelmedi yaz"}
      note={
        !isCancel && ending.data?.heldUntil != null
          ? `Araç ${wallText(ending.data.heldUntil)} saatine kadar kiracıyı bekler.`
          : undefined
      }
      paid={ending.data?.paid ?? 0}
      cut={{
        field: "cut",
        label: "Ödenenden kesilecek",
        hint: `En çok ${moneyText(most) as string} kesilir.`,
      }}
      reads={[ending]}
      onClose={onClose}
      onEnd={async (ended) => {
        await call(`rental.reservation.${kind}`, {
          reservation: reservation.id,
          ...ended,
        });
        toast.success(
          isCancel ? "Rezervasyon iptal edildi." : "Gelmedi olarak yazıldı."
        );
        onDone();
      }}
      testId="end-dialog"
    />
  );
};

type Dialog =
  | "cancel"
  | "collect"
  | "discount"
  | "edit"
  | "message"
  | "noShow"
  | "pay"
  | "plate"
  | "remove"
  | "reopen";

/** Rezervasyon: the place kept, until a contract is made of it or it ends without one. */
const ReservationPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const open = useOpen();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const reservation = await call<Reservation>("rental.reservation:get", id);
    const { customer, is_open: isOpen } = reservation;
    return {
      row: reservation,
      // What the renter paid for one that ended waits to go back.
      account:
        customer === null || isOpen
          ? null
          : await call<{ balance: number }>("party.account.state", {
              customer,
            }),
      // A consumer is waited for by the regulation, which also keeps their rent out of the cash till.
      ending: isOpen
        ? await call<Ending>("rental.reservation.ending", { reservation: id })
        : null,
    };
  }, [id, round]);
  const row = load.data?.row ?? null;
  useTabTitle(row === null ? null : `Rezervasyon · ${row.contact_name}`);
  const back = -Math.min(0, load.data?.account?.balance ?? 0);
  const shown = useAsked(dialog, load.isLoading);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const ask = (which: Dialog) => (): void => setDialog(which);
  const write = (which: Dialog, label: string): RecordAction => ({
    id: which,
    label,
    isWrite: true,
    onSelect: ask(which),
  });
  const isPending = row?.status === "pending";
  return (
    <>
      <RecordPage
        title={row === null ? "Rezervasyon" : row.contact_name}
        {...(row === null
          ? {}
          : {
              reference: row.code,
              status: {
                label: labelIn(RESERVATION_STATUSES, row.status) ?? "",
                tone: RESERVATION_STATUS_TONES[row.status] ?? "neutral",
              },
              meta: [
                row.code,
                row.vehicle_name,
                `${wallText(row.pickup_at)} – ${wallText(row.return_at)}`,
                row.is_open ? amountMeta(row.quoted_total, row.left) : null,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: "Kiralamalar",
          onClick: () =>
            navigation.navigate({ view: "rentals", tab: "reservations" }),
        }}
        {...(row?.is_open === true
          ? {
              nextStep: {
                label: "Sözleşmeye çevir",
                isWrite: true,
                onClick: () =>
                  navigation.navigate({ view: "rental-new", reservation: id }),
              },
            }
          : back > 0
            ? {
                nextStep: {
                  label: "Ödemeyi iade et",
                  isWrite: true,
                  onClick: ask("pay"),
                },
              }
            : {})}
        actions={[
          ...(row?.is_open === true
            ? [
                ...(isPending
                  ? [
                      {
                        id: "confirm",
                        label: "Kesinleştir",
                        isWrite: true,
                        onSelect: () =>
                          act(async () => {
                            await call("rental.reservation.confirm", {
                              reservation: id,
                            });
                            toast.success("Rezervasyon kesinleşti.");
                            changed();
                          }),
                      },
                    ]
                  : []),
                write("collect", "Ön ödeme al"),
                ...(row.vehicle === null ? [write("plate", "Plaka ata")] : []),
                ...(row.quoted_total === null
                  ? []
                  : [write("discount", "İskonto uygula")]),
                write("edit", "Düzenle"),
              ]
            : []),
          ...(row === null
            ? []
            : [
                {
                  id: "print",
                  label: "Rezervasyon formunu yazdır",
                  onSelect: () =>
                    print({ output: "reservation-confirm", record: id }),
                },
              ]),
          ...(row?.is_open === true
            ? [
                write("noShow", "Gelmedi"),
                { ...write("cancel", "İptal et"), isDanger: true },
                { ...write("remove", "Sil"), isDanger: true },
              ]
            : []),
          ...(row !== null && ["cancelled", "no_show"].includes(row.status)
            ? [
                write(
                  "reopen",
                  row.status === "no_show"
                    ? "Gelmedi kaydını geri al"
                    : "İptali geri al"
                ),
              ]
            : []),
        ]}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="reservation"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <ContentCard title="Rezervasyon">
                    <FormGrid>
                      <Fact label="Alış">{wallText(row.pickup_at)}</Fact>
                      <Fact label="Dönüş">{wallText(row.return_at)}</Fact>
                      {row.quoted_total !== null &&
                        discountLines(row.quoted_total, discountOfRow(row)).map(
                          ({ term, description }) => (
                            <Fact key={term} label={term}>
                              {description}
                            </Fact>
                          )
                        )}
                      <Fact label="Tutar">
                        {moneyText(row.quoted_total) ?? "Fiyatı yok"}
                      </Fact>
                      {row.quoted_total !== null && (
                        <>
                          <Fact label="Ödenen">{moneyText(row.paid)}</Fact>
                          <Fact label="Kalan">{moneyText(row.left)}</Fact>
                        </>
                      )}
                      <Fact
                        label={row.vehicle === null ? "Araç sınıfı" : "Araç"}
                      >
                        <Reference
                          text={row.vehicle_name}
                          onOpen={open("vehicle", row.vehicle)}
                        />
                      </Fact>
                      <Fact label="Teslim yeri">{row.pickup_place}</Fact>
                      <Fact label="İade yeri">{row.return_place}</Fact>
                      <Fact label="Nereden geldi">
                        {labelIn(CHANNELS, row.channel)}
                      </Fact>
                      {row.contract !== null && (
                        <Fact label="Sözleşme">
                          <Reference
                            text="Kiralamayı aç"
                            onOpen={open("rental", row.contract)}
                          />
                        </Fact>
                      )}
                      {row.cancel_reason !== null && (
                        <Fact label="İptal nedeni" span={12}>
                          {row.cancel_reason}
                        </Fact>
                      )}
                      <Fact label="Not" span={12}>
                        {row.note}
                      </Fact>
                    </FormGrid>
                  </ContentCard>
                  <ContentCard title="Kiracı">
                    <FormGrid>
                      <Fact label="Ad soyad">
                        <Reference
                          text={row.contact_name}
                          onOpen={open("customer", row.customer)}
                        />
                      </Fact>
                      <Fact label="Telefon">
                        <PhoneWithMessage
                          phone={row.phone}
                          onWrite={ask("message")}
                        />
                      </Fact>
                      <Fact label="E-posta">{row.contact_email}</Fact>
                      <Fact label="Kimlik no">{row.contact_id_no}</Fact>
                      <Fact label="Ek sürücü" span={6}>
                        {row.additional_driver}
                      </Fact>
                    </FormGrid>
                  </ContentCard>
                </>
              ),
          },
        ]}
      />
      {row === null || shown === null ? null : shown === "edit" ? (
        <ReservationDialog row={row} onClose={close} onSaved={changed} />
      ) : shown === "plate" ? (
        <ProgramRecordDialog
          record="reservation"
          row={row}
          fields={FORM_FIELDS.reservationPlate}
          title={`Plaka ata · ${row.contact_name}`}
          description={`${formatDay(row.pickup_at.slice(0, 10))} alışı için sınıftan bir araç seçin.`}
          onClose={close}
          onSaved={() => {
            toast.success("Plaka atandı.");
            changed();
          }}
        />
      ) : shown === "collect" ? (
        <CollectFor
          source={{ type: TRIP_RECORD_TYPES.reservation, id }}
          name={row.contact_name}
          suggested={row.left ?? 0}
          {...(load.data?.ending?.heldUntil == null
            ? {}
            : { methods: NO_CASH })}
          onClose={close}
          onCollected={changed}
        />
      ) : shown === "discount" ? (
        <DiscountDialog
          record="rental.reservation"
          id={id}
          name={row.contact_name}
          total={(row.quoted_total ?? 0) + row.discount_amount}
          value={discountOfRow(row).discount}
          onClose={close}
          onDone={changed}
        />
      ) : shown === "pay" ? (
        <PayDialog
          customer={{ id: row.customer as string, name: row.contact_name }}
          suggested={back}
          onClose={close}
          onPaid={changed}
        />
      ) : shown === "message" ? (
        <Message to={reservationMessage(row)} onClose={close} />
      ) : shown === "reopen" ? (
        <AskFirst
          title="Rezervasyon yeniden açılsın mı?"
          description="Rezervasyon yeniden kiracıyı bekler; parası durmuyorsa “Teyit bekliyor” olur. Geri verdiğiniz para varsa verilmiş sayılır."
          confirmLabel="Yeniden aç"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await call("rental.reservation.reopen", { reservation: id });
            toast.success("Rezervasyon yeniden açıldı.");
            changed();
          }}
        />
      ) : shown === "remove" ? (
        <AskFirst
          title="Rezervasyon silinsin mi?"
          description="Yanlış girilen rezervasyon içindir. Vazgeçen müşteride İptal et'i kullanın; kaydı durur."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            await call("rental.reservation:remove", {
              id,
              version: row.version,
            });
            toast.success("Rezervasyon silindi.");
            land({ view: "rentals", tab: "reservations" }, "replace");
          }}
        />
      ) : (
        <EndDialog
          reservation={row}
          kind={shown}
          onClose={close}
          onDone={changed}
        />
      )}
    </>
  );
};

export { reservationMessage, ReservationPage };
