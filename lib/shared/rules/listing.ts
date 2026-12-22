import { LISTING_MARKS } from "../messages";

/** What a listing's marks are filled with; an empty one has nothing to say. */
type ListingValues = Readonly<Record<(typeof LISTING_MARKS)[number], string>>;

const MARK = /\{([^{}]+)\}/g;
const SEPARATOR = " · ";

const isMark = (name: string): name is (typeof LISTING_MARKS)[number] =>
  (LISTING_MARKS as readonly string[]).includes(name);

/** The marks a listing's text has that nothing fills. */
const unknownMarks = (text: string): readonly string[] =>
  [...text.matchAll(MARK)]
    .map(([, name]) => name as string)
    .filter((name) => !isMark(name));

/**
 * The listing's text with its marks filled. A part (between two “·”) whose marks are all empty is
 * left out, and so is a line left with nothing: “Hasar kaydı:” is never written with no answer.
 */
const fillListing = (text: string, values: ListingValues): string =>
  text
    .split("\n")
    .flatMap((line) => {
      const parts = line.split(SEPARATOR).filter((part) => {
        const marks = [...part.matchAll(MARK)].map(
          ([, name]) => name as string
        );
        return (
          marks.length === 0 ||
          marks.some((name) => !isMark(name) || values[name] !== "")
        );
      });
      if (parts.length === 0) return [];
      return [
        parts
          .map((part) =>
            part
              .replace(MARK, (whole, name: string) =>
                isMark(name) ? values[name] : whole
              )
              .replace(/ {2,}/g, " ")
              .trim()
          )
          .join(SEPARATOR),
      ];
    })
    .join("\n");

export type { ListingValues };
export { fillListing, unknownMarks };
