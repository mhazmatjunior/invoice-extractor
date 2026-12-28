import sharp from "sharp";
import { extractText, getDocumentProxy, inspectPages, renderPageAsImage } from "unpdf";
import { UserError } from "./user-error";

export const MAX_BYTES = 4 * 1024 * 1024; // Vercel rejects request bodies over 4.5 MB
const MAX_PAGES = 5;
const MAX_SCANNED_PAGES = 2; // each picture costs about 2,000 tokens
const MAX_CHARS = 12_000;

export type ReadDocument = { kind: "text"; text: string } | { kind: "images"; images: string[] };

const startsWith = (bytes: Uint8Array, text: string, at = 0) =>
  [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));

/** Looks at the content, because a file name or type sent by a browser can be wrong. */
function detectType(bytes: Uint8Array): "pdf" | "image" {
  if (startsWith(bytes, "%PDF-")) return "pdf";
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && startsWith(bytes, "PNG", 1);
  const isWebp = startsWith(bytes, "RIFF") && startsWith(bytes, "WEBP", 8);
  if (isJpeg || isPng || isWebp) return "image";
  throw new UserError("Use a PDF, JPG, PNG or WebP file.", 415);
}

async function toDataUrl(bytes: Uint8Array): Promise<string> {
  try {
    const jpeg = await sharp(bytes, { limitInputPixels: 50_000_000 })
      .rotate() // photos from phones are often stored sideways
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    throw new UserError("This picture could not be opened. It may be damaged or too large.");
  }
}

async function readPdf(bytes: Uint8Array): Promise<ReadDocument> {
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes);
  } catch (error) {
    const locked = (error as Error).name === "PasswordException";
    throw new UserError(locked ? "This PDF has a password. Remove it and try again." : "This PDF could not be opened.");
  }
  try {
    if (pdf.numPages > MAX_PAGES) throw new UserError(`This PDF has ${pdf.numPages} pages. The limit is ${MAX_PAGES}.`);

    // Invisible text can say something different from what a person sees, so pages with any are read as pictures.
    const { pages } = await inspectPages(pdf);
    if (pages.every((p) => p.textLength >= 20 && p.invisibleTextLength === 0)) {
      const { text } = await extractText(pdf, { mergePages: false });
      const joined = text.join("\n\n").trim();
      if (joined.length > MAX_CHARS) throw new UserError("This document has too much text for the demo.");
      return { kind: "text", text: joined };
    }

    if (pdf.numPages > MAX_SCANNED_PAGES) {
      throw new UserError(`Scanned PDFs can have up to ${MAX_SCANNED_PAGES} pages.`);
    }
    const images: string[] = [];
    for (let page = 1; page <= pdf.numPages; page++) {
      const png = await renderPageAsImage(pdf, page, { canvasImport: () => import("@napi-rs/canvas"), width: 1400 });
      images.push(await toDataUrl(png as Uint8Array));
    }
    return { kind: "images", images };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function readDocument(bytes: Uint8Array): Promise<ReadDocument> {
  if (bytes.length === 0) throw new UserError("This file is empty.");
  if (bytes.length > MAX_BYTES) throw new UserError("The file is over 4 MB.", 413);
  if (detectType(bytes) === "pdf") return readPdf(bytes);
  return { kind: "images", images: [await toDataUrl(bytes)] };
}
