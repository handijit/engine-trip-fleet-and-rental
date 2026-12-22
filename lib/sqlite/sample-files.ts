import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

import { fileTypeOfExtension } from "@handijitcom/domain-attachment";
import type { EntityRef } from "@handijitcom/domain-attachment";

import type { TripWorld } from "./world";

const [WIDTH, HEIGHT] = [640, 400];
type Rgb = readonly [number, number, number];

/** What stands at a point of the picture: a car of one colour from its side, on a road. */
const pointOf = (x: number, y: number, paint: Rgb): Rgb => {
  const wheel = [190, 450].map((at) => Math.hypot(x - at, y - 285));
  if (wheel.some((far) => far < 22)) return [190, 196, 204];
  if (wheel.some((far) => far < 46)) return [34, 38, 46];
  const slope = Math.abs(x - 310) - (y - 120) * 0.55;
  if (y > 132 && y < 196 && slope < 88) return [168, 196, 218];
  if (y > 120 && y < 200 && slope < 104) return paint;
  if (y >= 200 && y < 285 && x > 90 && x < 550) return paint;
  return y < 300 ? [226, 233, 241] : [146, 153, 163];
};

const chunk = (type: string, body: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, "latin1"), body]);
  const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(body.length);
  check.writeUInt32BE(crc32(typed));
  return Buffer.concat([size, typed, check]);
};
/** A photo's stand-in: the car in its own colour. */
const carPicture = (paint: Rgb, subject: string): Buffer => {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1)
      rows.set(pointOf(x, y, paint), y * (WIDTH * 3 + 1) + 1 + x * 3);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDTH, 0);
  head.writeUInt32BE(HEIGHT, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("tEXt", Buffer.from(`Title\0${subject}`, "latin1")),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};
/** A paper's stand-in: one page that says it is a sample, and whose. */
const samplePage = (subject: string): Buffer => {
  const text = `BT /F1 28 Tf 72 740 Td (\\326rnek belge) Tj 0 -40 Td (${subject}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${String(text.length)} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  let page = "%PDF-1.4\n";
  const places = objects.map((object, index) => {
    const at = page.length;
    page += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  const start = page.length;
  page += `xref\n0 6\n0000000000 65535 f \n${places.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${String(start)}\n%%EOF\n`;
  return Buffer.from(page, "latin1");
};

type SampleFile = {
  /** What the page is about, in plain letters: a plate and the paper's name. */
  readonly subject: string;
  readonly entity: EntityRef;
  readonly category: string;
  readonly issuedOn: string;
  /** A photo of a car of this colour; a page without it. */
  readonly paint?: Rgb;
};

/** Puts a sample's file beside the company's data, where main keeps them, and records it. */
const attachSample = (
  { data, services: { attachments } }: TripWorld,
  { category, entity, issuedOn, paint, subject }: SampleFile
): void => {
  const extension = paint === undefined ? "pdf" : "png";
  const bytes =
    paint === undefined ? samplePage(subject) : carPicture(paint, subject);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const { file } = data.db
    .prepare("SELECT file FROM pragma_database_list WHERE name = 'main'")
    .get() as { file: string };
  const folder = join(dirname(file), "attachments");
  const storedName = `${hash}.${extension}`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, storedName), bytes);
  const { kind, mime } = fileTypeOfExtension(extension) as NonNullable<
    ReturnType<typeof fileTypeOfExtension>
  >;
  attachments.putFile({
    hash,
    storedName,
    size: bytes.length,
    mime,
    extension,
    kind,
    width: paint === undefined ? null : WIDTH,
    height: paint === undefined ? null : HEIGHT,
    thumbnail: null,
  });
  attachments.createDocument({
    entity,
    category,
    issuedOn,
    file: { hash, fileName: `${category}.${extension}` },
  });
};

export type { Rgb, SampleFile };
export { attachSample };
