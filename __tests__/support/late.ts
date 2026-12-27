import { act, fireEvent, screen } from "@testing-library/react";

type Gate = {
  /** For `show`: what a channel waits for, or fails with. */
  readonly until: (
    channel: string,
    input: unknown
  ) => Promise<void> | undefined;
  /** The answers of a channel asked from now on wait until they are let go. */
  readonly hold: (channel: string) => void;
  readonly release: (channel: string) => Promise<void>;
  /** A channel fails, for every question or for some, until it is mended. */
  readonly fail: (channel: string, isFor?: (input: unknown) => boolean) => void;
  readonly mend: (channel: string) => void;
};

/** Lets what was answered be drawn. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 30));
  });

/** Answers that come late, or not at all, when the test says so. */
const gate = (): Gate => {
  const waiting = new Map<string, (() => void)[]>();
  const broken = new Map<string, (input: unknown) => boolean>();
  return {
    until: async (channel, input) => {
      if (broken.get(channel)?.(input) === true)
        throw new Error("the disk is gone");
      const line = waiting.get(channel);
      if (line !== undefined)
        await new Promise<void>((done) => {
          line.push(done);
        });
    },
    hold: (channel) => {
      waiting.set(channel, []);
    },
    release: async (channel) => {
      const line = waiting.get(channel) ?? [];
      waiting.delete(channel);
      for (const done of line) done();
      await settle();
    },
    fail: (channel, isFor = () => true) => {
      broken.set(channel, isFor);
    },
    mend: (channel) => {
      broken.delete(channel);
    },
  };
};

/** Picks an option of a choice by what it says. */
const pick = async (label: RegExp, option: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
  await settle();
};

export { gate, pick, settle };
