import { z } from "zod";

export const OFFER_VERDICTS = ["VERIFIED", "SUSPICIOUS", "MISMATCH", "UNVERIFIABLE"] as const;
export type OfferVerdict = (typeof OFFER_VERDICTS)[number];

export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "OTHER"] as const;
export type OfferCurrency = (typeof CURRENCIES)[number];

export const PAYMENT_PERIODS = ["ANNUAL", "MONTHLY", "MULTI_YEAR", "UNKNOWN"] as const;
export type PaymentPeriod = (typeof PAYMENT_PERIODS)[number];

export const extractedOfferSchema = z
  .object({
    candidateName: z.string().trim().min(1).max(160).nullable(),
    candidateEmail: z.string().trim().email().nullable().catch(null),
    companyName: z.string().trim().min(1).max(160).nullable(),
    roleTitle: z.string().trim().min(1).max(160).nullable(),
    offerId: z.string().trim().min(1).max(80).nullable(),
    currency: z.enum(CURRENCIES).default("INR"),
    paymentPeriod: z.enum(PAYMENT_PERIODS).default("ANNUAL"),
    baseSalary: z.number().finite().nonnegative().nullable(),
    hra: z.number().finite().nonnegative().nullable(),
    allowances: z.number().finite().nonnegative().nullable(),
    employerPf: z.number().finite().nonnegative().nullable(),
    variableCompensation: z.number().finite().nonnegative().nullable(),
    equityAnnualized: z.number().finite().nonnegative().nullable(),
    equityTotalGrant: z.number().finite().nonnegative().nullable(),
    equityVestingYears: z.number().finite().positive().max(10).nullable(),
    statedTotalCtc: z.number().finite().nonnegative().nullable(),
    totalCtcInWords: z.string().trim().max(300).nullable(),
    statedFixedCtc: z.number().finite().nonnegative().nullable(),
  })
  .strict();

export type ExtractedOfferData = z.infer<typeof extractedOfferSchema>;

export type ForensicSeverity = "INFO" | "LOW" | "MEDIUM" | "HIGH";

export interface ForensicSignal {
  code:
    | "METADATA_DESIGN_TOOL"
    | "METADATA_MODIFIED_AFTER_CREATE"
    | "INCREMENTAL_UPDATES_DETECTED"
    | "MIXED_FONT_FAMILIES"
    | "FONT_SIZE_ANOMALY"
    | "BASELINE_MISALIGNMENT"
    | "OVERLAY_WHITEOUT_SUSPECT"
    | "RASTERIZED_IMAGE_ONLY_PDF"
    | "ACTIVE_CONTENT_DETECTED";
  severity: ForensicSeverity;
  explanation: string;
  /** Signals are investigative indicators only, never standalone proof of forgery. */
  isConclusiveProof: false;
}

export interface PdfForensicReport {
  pageCount: number;
  metadata: {
    creator: string | null;
    producer: string | null;
    creationDate: string | null;
    modDate: string | null;
  };
  eofMarkers: number;
  prevMarkers: number;
  hasDigitalSignature: boolean;
  distinctFonts: string[];
  extractedCharCount: number;
  imageObjectCount: number;
  isImageOnly: boolean;
  signals: ForensicSignal[];
}

export interface NearDuplicateMatch {
  offerId: string;
  ownerUid: string;
  similarity: number;
  conflictingSubmission: boolean;
  matchedCompanyName: string | null;
}

export interface DuplicateCheckResult {
  exactFileMatchOfferId: string | null;
  normalizedTextMatchOfferIds: string[];
  nearDuplicateMatches: NearDuplicateMatch[];
  reusedTemplateDetected: boolean;
  conflictingSubmissionDetected: boolean;
}

export interface GroundTruthDiff {
  field: string;
  submitted: string | number | null;
  expected: string | number | null;
}

export interface CtcVerificationResult {
  componentSum: number | null;
  statedTotalCtc: number | null;
  sumDiscrepancy: number | null;
  sumCheckStatus: "MATCH" | "MISMATCH" | "MISSING_VALUES";
  parsedWordsAmount: number | null;
  wordsVsNumbersStatus: "MATCH" | "MISMATCH" | "NOT_PRESENT";
  multiYearEquityInflationDetected: boolean;
  fixedTotal: number | null;
  variableTotal: number | null;
  statutoryPfStatus: "CONSISTENT" | "ANOMALY" | "NOT_APPLICABLE";
  groundTruthStatus: "MATCH" | "MISMATCH" | "UNAVAILABLE" | "COMPANY_UNVERIFIED";
  groundTruthDiffs: GroundTruthDiff[];
}

export interface CompanyGroundTruthOffer {
  id: string;
  companyId: string;
  companyName: string;
  offerCode: string;
  candidateEmailHash: string;
  candidateName: string;
  roleTitle: string;
  currency: OfferCurrency;
  paymentPeriod: PaymentPeriod;
  baseSalary: number;
  fixedCtc: number;
  variableCtc: number;
  equityAnnualized: number;
  totalCtc: number;
  issuedAt: string;
  status: "ACTIVE" | "RESCINDED";
  createdByUid: string;
  createdAt: string;
}

export const companyGroundTruthOfferSchema = z
  .object({
    offerCode: z.string().trim().min(2).max(80),
    candidateEmail: z.string().trim().email().toLowerCase(),
    candidateName: z.string().trim().min(2).max(140),
    roleTitle: z.string().trim().min(2).max(140),
    currency: z.enum(CURRENCIES).default("INR"),
    paymentPeriod: z.enum(["ANNUAL", "MONTHLY"]).default("ANNUAL"),
    baseSalary: z.number().finite().nonnegative(),
    fixedCtc: z.number().finite().nonnegative(),
    variableCtc: z.number().finite().nonnegative(),
    equityAnnualized: z.number().finite().nonnegative().default(0),
    totalCtc: z.number().finite().positive(),
    issuedAt: z.string().trim().min(4).max(40),
  })
  .strict();

export interface OfferRecord {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  storagePath: string;
  originalFileName: string;
  fileSizeBytes: number;
  sha256: string;
  normalizedTextHash: string;
  textShingles: string[];
  forensicReport: PdfForensicReport;
  duplicateCheck: DuplicateCheckResult;
  ocrUsed: boolean;
  ocrError: string | null;
  extractionSource: "GEMINI" | "CACHE" | "UNAVAILABLE";
  extractionError: string | null;
  extractedData: ExtractedOfferData | null;
  ctcVerification: CtcVerificationResult;
  verdict: OfferVerdict;
  verdictReasons: string[];
  matchedCompanyId: string | null;
  matchedGroundTruthId: string | null;
  createdAt: string;
  updatedAt: string;
}
