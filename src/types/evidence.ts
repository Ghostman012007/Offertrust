import { z } from "zod";
import type { CompanyStatus } from "@/types/company";
import type {
  CtcVerificationResult,
  ExtractedOfferData,
  GroundTruthDiff,
  OfferVerdict,
  PdfForensicReport,
} from "@/types/offer";

export const FRAUD_REPORT_TYPES = [
  "FORGED_CANDIDATE_OFFER",
  "ALTERED_COMPENSATION",
  "NON_ISSUED_OFFER",
  "FAKE_RECRUITER_IDENTITY",
  "IMPERSONATOR_HR",
  "SUSPICIOUS_COMPANY_DOMAIN",
  "FAKE_RECRUITER_EMAIL",
] as const;
export type FraudReportType = (typeof FRAUD_REPORT_TYPES)[number];

export const QUALIFYING_EVIDENCE_GROUNDS = [
  "VERIFIED_COMPANY_NON_ISSUED_OFFER",
  "VERIFIED_COMPANY_ALTERED_COMPENSATION",
  "VERIFIED_COMPANY_FORGED_DOCUMENT",
  "CRYPTOGRAPHIC_DUPLICATE_WITH_ATTESTATION",
] as const;
export type QualifyingEvidenceGround = (typeof QUALIFYING_EVIDENCE_GROUNDS)[number];

export const NON_QUALIFYING_SIGNALS = [
  "AI_SUSPICION_ONLY",
  "METADATA_ANOMALY_ONLY",
  "OCR_LOW_CONFIDENCE",
  "UNVERIFIED_COMPANY_ATTESTATION",
] as const;
export type NonQualifyingSignal = (typeof NON_QUALIFYING_SIGNALS)[number];

export const BLACKLIST_STATUSES = ["ACTIVE", "UNDER_APPEAL", "UPHELD", "OVERTURNED"] as const;
export type BlacklistStatus = (typeof BLACKLIST_STATUSES)[number];

export const APPEAL_STATUSES = ["OPEN", "UNDER_REVIEW", "UPHELD", "OVERTURNED"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];

export interface EmlAnalysisResult {
  fromAddress: string | null;
  fromDomain: string | null;
  returnPathAddress: string | null;
  returnPathDomain: string | null;
  replyToAddress: string | null;
  replyToDomain: string | null;
  subject: string | null;
  date: string | null;
  messageId: string | null;
  receivedHopCount: number;
  spfResult: "PASS" | "FAIL" | "SOFTFAIL" | "NONE";
  dkimResult: "PASS" | "FAIL" | "NONE";
  dmarcResult: "PASS" | "FAIL" | "NONE";
  anomalies: string[];
}

export interface CompanyAttestationRecord {
  companyId: string;
  companyName: string;
  companyStatusAtAttestation: CompanyStatus;
  attestedByUid: string;
  attestationType: "NON_ISSUED_OFFER" | "ALTERED_COMPENSATION" | "FORGED_DOCUMENT";
  groundTruthOfferId: string | null;
  expectedOfferCode: string | null;
  expectedTotalCtc: number | null;
  expectedBaseSalary: number | null;
  expectedRoleTitle: string | null;
  notes: string;
  attestedAt: string;
}

export interface FraudReportRecord {
  id: string;
  reporterUid: string;
  reporterRole: string;
  reporterCompanyId: string | null;
  reportType: FraudReportType;
  subjectCandidateUid: string | null;
  subjectCandidateEmail: string | null;
  subjectCompanyId: string | null;
  suspiciousDomain: string | null;
  suspiciousRecruiterEmail: string | null;
  offerId: string | null;
  emlStoragePath: string | null;
  emlSha256: string | null;
  emlAnalysis: EmlAnalysisResult | null;
  companyAttestation: CompanyAttestationRecord | null;
  description: string;
  evidenceBundleId: string | null;
  status: "OPEN" | "BUNDLED" | "RESOLVED" | "DISMISSED";
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceBundleManifest {
  manifestVersion: "1.0";
  bundleId: string;
  reportId: string;
  subjectCandidateUid: string | null;
  originalDocumentRef: string | null;
  originalDocumentHash: string | null;
  emlEvidenceRef: string | null;
  emlEvidenceHash: string | null;
  emlAnalysis: EmlAnalysisResult | null;
  extractedInformation: ExtractedOfferData | null;
  forensicResults: PdfForensicReport | null;
  ctcVerificationResults: CtcVerificationResult | null;
  companyGroundTruthAttestation: CompanyAttestationRecord | null;
  deterministicDifferences: GroundTruthDiff[];
  qualifyingGrounds: QualifyingEvidenceGround[];
  nonQualifyingSignals: NonQualifyingSignal[];
  verificationStatus: OfferVerdict | "EVIDENCE_ONLY";
  createdAt: string;
}

export interface EvidenceBundleRecord extends EvidenceBundleManifest {
  manifestSha256: string | null;
  locked: boolean;
  lockedAt: string | null;
  lockedByUid: string | null;
}

export interface BlacklistRecord {
  id: string;
  candidateUid: string;
  candidateEmail: string;
  evidenceBundleId: string;
  reportId: string;
  bundleSha256Snapshot: string;
  qualifyingGrounds: QualifyingEvidenceGround[];
  reason: string;
  decidedByUid: string;
  reporterUid: string;
  status: BlacklistStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BlacklistAppealRecord {
  id: string;
  blacklistRecordId: string;
  candidateUid: string;
  statement: string;
  supportingDetails: string | null;
  status: AppealStatus;
  resolutionReason: string | null;
  resolvedByUid: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateNotification {
  id: string;
  recipientUid: string;
  type: "BLACKLIST_ISSUED" | "APPEAL_RESOLVED";
  title: string;
  message: string;
  relatedRecordId: string;
  read: boolean;
  createdAt: string;
}

export const createFraudReportSchema = z
  .object({
    reportType: z.enum(FRAUD_REPORT_TYPES),
    subjectCandidateEmail: z.string().trim().email().toLowerCase().optional(),
    subjectCompanyId: z.string().trim().min(2).max(80).optional(),
    suspiciousDomain: z.string().trim().min(3).max(140).optional(),
    suspiciousRecruiterEmail: z.string().trim().email().toLowerCase().optional(),
    offerId: z.string().trim().min(3).max(80).optional(),
    description: z
      .string()
      .trim()
      .min(10, "Provide detailed evidence notes (min 10 chars).")
      .max(2000),
    attestation: z
      .object({
        attestationType: z.enum(["NON_ISSUED_OFFER", "ALTERED_COMPENSATION", "FORGED_DOCUMENT"]),
        groundTruthOfferId: z.string().trim().min(2).max(80).optional(),
        expectedOfferCode: z.string().trim().min(2).max(80).optional(),
        expectedTotalCtc: z.number().finite().nonnegative().optional(),
        expectedBaseSalary: z.number().finite().nonnegative().optional(),
        expectedRoleTitle: z.string().trim().min(2).max(140).optional(),
        notes: z.string().trim().min(5).max(1000),
      })
      .strict()
      .optional(),
  })
  .strict();

export const createEvidenceBundleSchema = z
  .object({
    reportId: z.string().trim().min(3, "Fraud report ID is required.").max(80),
  })
  .strict();

export const createBlacklistSchema = z
  .object({
    candidateUid: z.string().trim().min(2, "Candidate UID is required.").max(120),
    evidenceBundleId: z.string().trim().min(3, "Evidence Bundle ID is required.").max(80),
    reason: z.string().trim().min(10, "Detailed decision reason is required.").max(1500),
  })
  .strict();

export const createAppealSchema = z
  .object({
    blacklistRecordId: z.string().trim().min(3, "Blacklist record ID is required.").max(80),
    statement: z
      .string()
      .trim()
      .min(15, "Provide a clear appeal statement (min 15 chars).")
      .max(2500),
    supportingDetails: z.string().trim().max(1500).optional(),
  })
  .strict();

export const resolveAppealSchema = z
  .object({
    decision: z.enum(["UPHELD", "OVERTURNED"]),
    resolutionReason: z
      .string()
      .trim()
      .min(10, "Detailed resolution reason is required.")
      .max(1500),
  })
  .strict();
