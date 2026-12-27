import { PatternState } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { Modal } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

/** In a dialog's place while what it is made from is not there: the failure, with a retry. */
const Unread = ({
  title,
  read: { error, reload },
  onClose,
}: {
  readonly title: string;
  readonly read: FormRead;
  readonly onClose: () => void;
}): ReactElement =>
  error === null ? (
    <></>
  ) : (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      size="compact"
      testId="unread-dialog"
    >
      <PatternState isLoading={false} error={error} onRetry={reload}>
        {null}
      </PatternState>
    </Modal>
  );

/**
 * The dialog asked for on a page: while the page is read again after a save it waits, so that it
 * never opens over what the page said before. One already open stays.
 */
const useAsked = <Dialog,>(
  dialog: Dialog | null,
  isReading: boolean
): Dialog | null => {
  const [open, setOpen] = useState<Dialog | null>(null);
  const next = dialog === null || !isReading ? dialog : null;
  if (dialog === open || next === open) return open;
  setOpen(next);
  return next;
};

export { Unread, useAsked };
