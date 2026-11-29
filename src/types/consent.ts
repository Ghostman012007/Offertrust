import { z } from "zod";

export const CONSENT_FIELDS = [
  "authenticityStatus",
  "verifiedCtc",
  "fixedVariableBreakdown",
  "role",
  "issuer",
] as const;
export type ConsentField = (typeof CONSENT_FIELDS)[number];

export const CONSENT_STATUSES = [
  "PENDING",
  "APPROVED",
  "PARTIAL",
  "DENIED",
  "REVOKED",
  "EXPIRED",
] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

export interface ConsentRequestRecord {
  id: string;
  offerId: string;
  candidateUid: string;
  candidateEmail: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  companyId: string;
  companyName: string;
  purpose: string;
  requestedFields: ConsentField[];
  approvedFields: ConsentField[];
  status: ConsentStatus;
  expiresAt: string;
  respondedAt: string | null;
  revokedAt: string | null;
  revokedByUid: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentAccessLog {
  id: string;
  requestId: string;
  offerId: string;
  candidateUid: string;
  requesterUid: string;
  requesterEmail: string;
  companyId: string;
  companyName: string;
  requestedFields: ConsentField[];
  approvedFields: ConsentField[];
  decision: ConsentStatus;
  fieldsViewed: ConsentField[];
  accessPurpose: string;
  outcome: "SUCCESS" | "DENIED";
  expiresAt: string;
  revokedAt: string | null;
  timestamp: string;
}

export interface ConsentedOfferProjection {
  offerId: string;
  consentRequestId: string;
  approvedFields: ConsentField[];
  expiresAt: string;
  authenticityStatus?: {
    verdict: string;
    groundTruthStatus: string;
    sumCheckStatus: string;
    wordsVsNumbersStatus: string;
  };
  verifiedCtc?: {
    statedTotalCtc: number | null;
    currency: string;
    paymentPeriod: string;
  };
  fixedVariableBreakdown?: {
    baseSalary: number | null;
    hra: number | null;
    allowances: number | null;
    employerPf: number | null;
    fixedTotal: number | null;
    variableCompensation: number | null;
    equityAnnualized: number | null;
  };
  role?: {
    roleTitle: string | null;
  };
  issuer?: {
    companyName: string | null;
    matchedCompanyId: string | null;
  };
}

export const createConsentRequestSchema = z
  .object({
    candidateEmail: z.string().trim().email("Valid candidate email is required.").toLowerCase(),
    offerId: z.string().trim().min(3, "Offer ID is required.").max(80),
    purpose: z.string().trim().min(5, "Access purpose must be at least 5 characters.").max(500),
    requestedFields: z
      .array(z.enum(CONSENT_FIELDS))
      .min(1, "Select at least one field to request.")
      .max(CONSENT_FIELDS.length)
      .transform((fields) => [...new Set(fields)]),
    expiresInHours: z.coerce
      .number()
      .int()
      .min(1, "Expiry must be at least 1 hour.")
      .max(720, "Expiry cannot exceed 30 days (720 hours).")
      .default(168),
  })
  .strict();

export const respondConsentSchema = z
  .object({
    decision: z.enum(["APPROVE_ALL", "APPROVE_SELECTED", "DENY"]),
    approvedFields: z.array(z.enum(CONSENT_FIELDS)).max(CONSENT_FIELDS.length).optional(),
  })
  .strict();
