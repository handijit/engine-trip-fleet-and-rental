import { useNavigation, WriteFormDialog } from "@handijitcom/app-kit/react";
import { useEngine, useFormSave } from "@handijitcom/app-kit/program-react";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import { SalesInvoicePage } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { TRIP_RECORD_TYPES } from "@handijitcom/engine-trip-fleet-and-rental";
import type { SourceRef } from "@handijitcom/engine-trip-fleet-and-rental";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../dialogs/collect";
import { AskFirst } from "../dialogs/confirm";
import { act, CustomerField, useLanding } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";

type Invoice = SalesInvoiceRow & {
  readonly version: number;
  readonly customer: string;
  readonly reference: string | null;
  readonly origins: readonly SourceRef[];
  readonly isEInvoicePayer: boolean;
};

/** Whether a sales invoice stands: issued, and neither cancelled nor rejected. */
const isIssued = ({ document_type: type, status }: Invoice): boolean =>
  type === "sales_invoice" &&
  !["draft", "cancelled", "rejected"].includes(status);

/** The page of the record an invoice is made from; null when it has none (a month of a long rental). */
const routeOf = ([first]: readonly SourceRef[]): Route | null =>
  first?.type === TRIP_RECORD_TYPES.contract
    ? { view: "rental", id: first.id }
    : first?.type === TRIP_RECORD_TYPES.deal
      ? { view: "deal", id: first.id }
      : null;

/** Fatura alıcısı: another customer for a draft; whose debt it is does not change. */
const RecipientDialog = ({
  invoice,
  onClose,
  onSaved,
}: {
  readonly invoice: Invoice;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [customer, setCustomer] = useState<Named | null>(null);
  const save = useFormSave(["customer"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Fatura alıcısı"
      description={`Taslak ${invoice.party_name ?? ""} adına. Borç ve ödeme değişmez, yalnız faturanın kime kesileceği değişir.`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={customer !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("billing.invoice.recipient", {
              invoice: invoice.id,
              version: invoice.version,
              customer: customer?.id,
            }),
          customer === null
            ? [{ field: "customer", message: "Alıcıyı seçin." }]
            : []
        );
        if (!isDone) return;
        toast.success("Fatura alıcısı değişti.");
        onSaved();
      }}
      size="compact"
      testId="invoice-recipient-dialog"
    >
      <CustomerField
        label="Yeni alıcı"
        isRequired
        value={customer}
        onChange={setCustomer}
        error={save.fieldError("customer")}
      />
    </WriteFormDialog>
  );
};

/** Fatura: made from a rental, a charge or a sale; what is owed for it is that record's debt. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, has, print, saveFile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  // An act of the program's own (cancelled, another buyer) draws the page anew.
  const [round, setRound] = useState(0);
  const [asking, setAsking] = useState<{
    readonly kind: "cancel" | "recipient";
    readonly invoice: Invoice;
  } | null>(null);
  const done = (): void => {
    setAsking(null);
    setRound((value) => value + 1);
  };
  const read = {
    get: async (invoice: string): Promise<Invoice> => {
      const [row, more] = await Promise.all([
        call<Invoice>("billing.invoice:get", invoice),
        call<
          Pick<
            Invoice,
            | "isEInvoicePayer"
            | "open_amount"
            | "origins"
            | "reference"
            | "related"
          >
        >("billing.invoice.detail", { invoice }),
      ]);
      return {
        ...row,
        related: more.related ?? [],
        open_amount: more.open_amount ?? null,
        origins: more.origins,
        reference: more.reference,
        isEInvoicePayer: more.isEInvoicePayer,
      };
    },
    print: (record: string) => print({ output: "invoice", record }),
    // The page asks GİB's code of the lines without VAT first, when one has none.
    issue: ({ version }: Invoice, exemption: string | null) =>
      call("billing.invoice.issue", { invoice: id, version, exemption }),
    exempt: (
      { version }: Invoice,
      exemption: string,
      lines: readonly string[]
    ) =>
      call("billing.invoice.exemption", {
        invoice: id,
        version,
        exemption,
        lines,
      }),
  };
  // A gallery's invoice is printed only; it is no e-document.
  const port = has("deals")
    ? ({ eInvoice: false, port: read } as const)
    : {
        port: {
          ...read,
          check: (invoice: string) =>
            call<SalesInvoiceCheck>("billing.invoice.eInvoice.check", {
              invoice,
            }),
          portal: (invoice: string) =>
            call<EArchivePortalSheet>("billing.invoice.eArchive.portal", {
              invoice,
            }),
          // Main asks where, writes GİB's file and says its name itself.
          saveFile: async (invoice: string) => {
            await saveFile({
              channel: "billing.invoice.eInvoice",
              input: { invoice },
            });
            return { fileName: null };
          },
          recordEDocument: (
            invoice: string,
            {
              number,
              uuid,
            }: { readonly number: string | null; readonly uuid: string | null }
          ) =>
            call("billing.invoice.eDocument", {
              invoice,
              number: number ?? "",
              uuid: uuid ?? "",
            }),
        },
      };
  return (
    <>
      <SalesInvoicePage<Invoice>
        key={round}
        id={id}
        onBack={() => navigation.navigate({ view: "till", tab: "invoices" })}
        {...port}
        note={({ isEInvoicePayer, party_name: name }) =>
          isEInvoicePayer
            ? `${name ?? "Bu müşteri"} e-Fatura mükellefi: faturayı e-Fatura olarak gönderin.`
            : null
        }
        origin={({ origins, reference }) => {
          const route = routeOf(origins);
          return reference === null
            ? null
            : {
                label: term(
                  origins[0]?.type === TRIP_RECORD_TYPES.deal
                    ? "deal"
                    : "contract"
                ),
                value: reference,
                ...(route === null
                  ? {}
                  : { onOpen: () => navigation.navigate(route) }),
              };
        }}
        onOpenParty={(account) =>
          navigation.navigate({ view: "customer", id: account })
        }
        onOpenInvoice={(invoice) =>
          navigation.navigate({ view: "invoice", id: invoice })
        }
        renderCollect={({ invoice, onClose, onDone }) => (
          <CollectFor
            source={invoice.origins[0] ?? null}
            customer={invoice.customer}
            name={invoice.party_name ?? ""}
            suggested={invoice.open_amount ?? 0}
            onClose={onClose}
            onCollected={onDone}
          />
        )}
        renderReturn={({ invoice, onClose }) => (
          <AskFirst
            title="İade faturası hazırlansın mı?"
            description={`${invoice.number ?? "Fatura"} bütün kalemleriyle iade edilir. Önce taslak açılır; Faturayı kes'e basınca numara alır.`}
            confirmLabel="Taslağı hazırla"
            isDanger={false}
            onClose={onClose}
            onConfirm={async () => {
              const { id: draft } = await call<{ id: string }>(
                "billing.invoice.return",
                { invoice: invoice.id }
              );
              onClose();
              land({ view: "invoice", id: draft });
            }}
          />
        )}
        actions={(invoice) =>
          invoice.status === "draft"
            ? [
                ...(invoice.document_type === "sales_invoice"
                  ? [
                      {
                        id: "recipient",
                        label: "Alıcıyı değiştir",
                        isWrite: true,
                        onSelect: () =>
                          setAsking({ kind: "recipient", invoice }),
                      },
                    ]
                  : []),
                {
                  id: "remove",
                  label: "Taslağı sil",
                  isDanger: true,
                  onSelect: () =>
                    act(async () => {
                      await call("billing.invoice:remove", {
                        id,
                        version: invoice.version,
                      });
                      toast.success("Fatura taslağı silindi.");
                      land(
                        routeOf(invoice.origins) ?? {
                          view: "till",
                          tab: "invoices",
                        },
                        "replace"
                      );
                    }),
                },
              ]
            : isIssued(invoice)
              ? [
                  {
                    id: "cancel",
                    label: "Faturayı iptal et",
                    isWrite: true,
                    isDanger: true,
                    onSelect: () => setAsking({ kind: "cancel", invoice }),
                  },
                ]
              : []
        }
      />
      {asking?.kind === "recipient" && (
        <RecipientDialog
          invoice={asking.invoice}
          onClose={() => setAsking(null)}
          onSaved={done}
        />
      )}
      {asking?.kind === "cancel" && (
        <AskFirst
          title="Fatura iptal edilsin mi?"
          description={`${asking.invoice.number ?? ""} listede "İptal" yazısıyla kalır. Kayıt, borç ve alınan ödeme değişmez; fatura doğru alıcıya yeniden kesilebilir.${
            (asking.invoice.e_document_number ?? "") === ""
              ? ""
              : ` ${asking.invoice.e_document_number ?? ""} numaralı e-belge burada iptal edilmez, kesildiği yerde ayrıca iptal edin.`
          }`}
          confirmLabel="Faturayı iptal et"
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            await call("billing.invoice.cancel", { invoice: id });
            toast.success("Fatura iptal edildi.");
            done();
          }}
        />
      )}
    </>
  );
};

export { InvoicePage };
