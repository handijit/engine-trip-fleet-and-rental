import { useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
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
import { useLanding, act } from "../kit";
import type { Route } from "../routes";

type Invoice = SalesInvoiceRow & {
  readonly version: number;
  readonly customer: string;
  readonly reference: string | null;
  readonly origins: readonly SourceRef[];
};

/** The page of the record an invoice is made from; null when it has none (a month of a long rental). */
const routeOf = ([first]: readonly SourceRef[]): Route | null =>
  first?.type === TRIP_RECORD_TYPES.contract
    ? { view: "rental", id: first.id }
    : first?.type === TRIP_RECORD_TYPES.deal
      ? { view: "deal", id: first.id }
      : null;

/** Fatura: made from a rental, a charge or a sale; what is owed for it is that record's debt. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, has, print, saveFile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const landing = useLanding();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const read = {
    get: async (invoice: string): Promise<Invoice> => {
      const [row, more] = await Promise.all([
        call<Invoice>("billing.invoice:get", invoice),
        call<
          Pick<Invoice, "open_amount" | "origins" | "reference" | "related">
        >("billing.invoice.detail", { invoice }),
      ]);
      return {
        ...row,
        related: more.related ?? [],
        open_amount: more.open_amount ?? null,
        origins: more.origins,
        reference: more.reference,
      };
    },
    print: (record: string) => print({ output: "invoice", record }),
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
    <SalesInvoicePage<Invoice>
      key={round}
      id={id}
      onBack={() => navigation.navigate({ view: "till", tab: "invoices" })}
      {...port}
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
            landing.navigate({ view: "invoice", id: draft });
          }}
        />
      )}
      nextStep={(invoice) =>
        invoice.status === "draft"
          ? {
              label: "Faturayı kes",
              isWrite: true,
              onClick: () =>
                void act(async () => {
                  await call("billing.invoice.issue", {
                    invoice: id,
                    version: invoice.version,
                  });
                  toast.success("Fatura kesildi.");
                  setRound(round + 1);
                }),
            }
          : null
      }
      actions={(invoice) =>
        invoice.status === "draft"
          ? [
              {
                id: "remove",
                label: "Taslağı sil",
                isDanger: true,
                onSelect: () =>
                  void act(async () => {
                    await call("billing.invoice:remove", {
                      id,
                      version: invoice.version,
                    });
                    toast.success("Fatura taslağı silindi.");
                    landing.navigate(
                      routeOf(invoice.origins) ?? {
                        view: "till",
                        tab: "invoices",
                      }
                    );
                  }),
              },
            ]
          : []
      }
    />
  );
};

export { InvoicePage };
