import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { ValidationError } from "@/lib/errors";

export const MAX_OFFER_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MIN_OFFER_PDF_BYTES = 64;
export const MAX_OFFER_PDF_PAGES = 15;

const PDF_MAGIC_PREFIX = Buffer.from("%PDF-1.", "ascii");

export interface ValidatedPdfUpload {
  bytes: Buffer;
  sha256: string;
  sanitizedFileName: string;
  storagePath: string;
  sizeBytes: number;
}

export function computeSha256Hex(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function sanitizeDisplayFileName(rawName: string): string {
  const base = path.basename(rawName || "offer.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
  return base.slice(0, 120) || "offer.pdf";
}

export function validatePdfUpload(params: {
  bytes: Buffer;
  mimeType: string | null;
  fileName: string;
  ownerUid: string;
  offerId: string;
}): ValidatedPdfUpload {
  const { bytes, mimeType, fileName, ownerUid, offerId } = params;

  if (bytes.byteLength === 0) {
    throw new ValidationError("Uploaded PDF file is empty.");
  }

  if (bytes.byteLength < MIN_OFFER_PDF_BYTES) {
    throw new ValidationError("Uploaded file is too small to be a valid PDF document.");
  }

  if (bytes.byteLength > MAX_OFFER_PDF_BYTES) {
    throw new ValidationError("Uploaded PDF exceeds the 10 MB maximum file size limit.");
  }

  if (
    mimeType &&
    mimeType !== "application/pdf" &&
    mimeType !== "application/x-pdf" &&
    mimeType !== "application/octet-stream"
  ) {
    throw new ValidationError("Invalid file MIME type. Only PDF documents are accepted.");
  }

  if (bytes.subarray(0, PDF_MAGIC_PREFIX.length).compare(PDF_MAGIC_PREFIX) !== 0) {
    throw new ValidationError("Invalid file signature. Uploaded bytes are not a valid PDF.");
  }

  const tailWindow = bytes.subarray(Math.max(0, bytes.byteLength - 2048)).toString("latin1");
  if (!tailWindow.includes("%%EOF")) {
    throw new ValidationError("Malformed PDF structure: missing %%EOF trailer.");
  }

  const sha256 = computeSha256Hex(bytes);
  const safeUid = ownerUid.replace(/[^a-zA-Z0-9_-]/g, "_");
  const storagePath = `offers/${safeUid}/${offerId}/${randomUUID()}.pdf`;

  return {
    bytes,
    sha256,
    sanitizedFileName: sanitizeDisplayFileName(fileName),
    storagePath,
    sizeBytes: bytes.byteLength,
  };
}
