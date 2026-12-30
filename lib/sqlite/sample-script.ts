import type { SampleScript } from "@handijitcom/engine-kit/sqlite";
import type { AttachmentStore } from "@handijitcom/domain-attachment/sqlite";

/** A file already beside the company's data, with the record it belongs to. */
type SampleDocument = {
  readonly file: Parameters<AttachmentStore["putFile"]>[0];
  readonly document: Parameters<AttachmentStore["createDocument"]>[0];
};
/** What the engine's sample scripts are told besides. */
type TripSampleExtra = {
  /**
   * Does something without asking for the files a sale needs or the company's facts a contract
   * is printed with: the sample is loaded before they are written, and never makes them up.
   */
  readonly withoutPapers: (work: () => void) => void;
  /** The company's data file; main keeps the attachments in the folder beside it. */
  readonly dataFile: string;
  readonly attach: (one: SampleDocument) => void;
  /** Nobody has opened the till yet: its past evenings are the sample's to write. */
  readonly isTillNew: () => boolean;
  /** What the bank held on a day, before the sample's transfers; a bank the company has is left as it is. */
  readonly openBank: (balance: number, day: string) => void;
};
type TripSampleScript = SampleScript<TripSampleExtra>;

export type { SampleDocument, TripSampleExtra, TripSampleScript };
