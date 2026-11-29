import { ImageAnnotatorClient } from "@google-cloud/vision";
import { getAiServerEnv } from "@/lib/env";

export const MAX_OCR_PDF_PAGES = 5;
const OCR_TIMEOUT_MS = 15_000;

export interface OcrResult {
  text: string;
  pagesProcessed: number;
}

export interface OcrGateway {
  extractTextFromPdf(pdfBytes: Buffer, pageCount: number): Promise<OcrResult>;
}

export class OcrProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrProcessingError";
  }
}

export function createCloudVisionOcrGateway(): OcrGateway {
  return {
    async extractTextFromPdf(pdfBytes: Buffer, pageCount: number): Promise<OcrResult> {
      if (typeof window !== "undefined") {
        throw new Error("Security violation: Cloud Vision SDK cannot run in browser context.");
      }

      const aiEnv = getAiServerEnv();
      const boundedPageCount = Math.max(1, Math.min(pageCount, MAX_OCR_PDF_PAGES));
      const pages = Array.from({ length: boundedPageCount }, (_, idx) => idx + 1);

      const client = new ImageAnnotatorClient(
        aiEnv.GOOGLE_CLOUD_PROJECT ? { projectId: aiEnv.GOOGLE_CLOUD_PROJECT } : undefined,
      );

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new OcrProcessingError("Cloud Vision OCR timed out.")),
            OCR_TIMEOUT_MS,
          );
        });

        const [batchResponse] = await Promise.race([
          client.batchAnnotateFiles({
            requests: [
              {
                inputConfig: {
                  mimeType: "application/pdf",
                  content: pdfBytes.toString("base64"),
                },
                features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
                pages,
              },
            ],
          }),
          timeoutPromise,
        ]);

        const fileResp = batchResponse.responses?.[0];
        const pageTexts =
          fileResp?.responses
            ?.map((r) => r.fullTextAnnotation?.text ?? "")
            .filter((t) => t.trim().length > 0) ?? [];

        return {
          text: pageTexts.join("\n"),
          pagesProcessed: pages.length,
        };
      } catch (error) {
        if (error instanceof OcrProcessingError) {
          throw error;
        }
        throw new OcrProcessingError(
          error instanceof Error ? error.message : "Cloud Vision OCR failed.",
        );
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    },
  };
}
