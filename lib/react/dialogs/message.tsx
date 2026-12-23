import { MessageDialog, useEngine } from "@handijitcom/app-kit/program-react";
import type {
  CommonMarks,
  MessageAsk,
} from "@handijitcom/app-kit/program-react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-trip-fleet-and-rental";
import type { MessageText } from "@handijitcom/engine-trip-fleet-and-rental";
import type { ReactElement } from "react";

/** Whom a message is written to and the ready texts that fit, the first offered first. */
type MessageTo = {
  readonly name: string;
  readonly phone: string | null;
  readonly asks: readonly MessageAsk[];
};

/** The program's ready texts, and what it calls the one they are written to. */
const useMessageTexts = (): {
  readonly texts: readonly MessageText[];
  readonly commonMarks: CommonMarks;
} => {
  const { has } = useEngine();
  return {
    texts: MESSAGE_TEXTS.filter(({ module }) => has(module)),
    commonMarks: { recipient: has("rental") ? "kiracı" : "müşteri" },
  };
};

/** No ready text fits: the message starts empty, in the user's own words. */
const OWN_WORDS: readonly MessageAsk[] = [{ kind: "own", values: {} }];

/** "Mesaj yaz": the program sends nothing; WhatsApp opens with the text. */
const Message = ({
  to: { name, phone, asks },
  onSent,
  onClose,
}: {
  readonly to: MessageTo;
  /** WhatsApp opened or the text was copied. */
  readonly onSent?: () => void;
  readonly onClose: () => void;
}): ReactElement => (
  <MessageDialog
    {...useMessageTexts()}
    asks={asks.length === 0 ? OWN_WORDS : asks}
    recipient={{ name, phone }}
    onClose={onClose}
    {...(onSent === undefined ? {} : { onOpened: onSent, onCopied: onSent })}
  />
);

export type { MessageTo };
export { Message, useMessageTexts };
