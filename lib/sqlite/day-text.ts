/** A day as a page and a paper write it: `24.12.2026`. */
const dayText = (date: string): string => date.split("-").reverse().join(".");

/** A moment as they write it: `24.12.2026 10:00`. */
const momentText = (at: string): string =>
  `${dayText(at.slice(0, 10))} ${at.slice(11)}`;

export { dayText, momentText };
