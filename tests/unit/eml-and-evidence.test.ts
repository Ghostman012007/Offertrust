import { describe, expect, it } from "vitest";
import {
  computeEvidenceManifestSha256,
  evaluateEvidenceQualifications,
  extractBundleManifest,
  verifyLockedEvidenceBundle,
} from "@/lib/evidence/bundle";
import { parseEmlEvidence } from "@/lib/evidence/eml-parser";
import type { EvidenceBundleRecord, FraudReportRecord } from "@/types/evidence";
import type { OfferRecord } from "@/types/offer";

describe("EML Parser & Cryptographic Evidence Bundle Locking", () => {
  it("parses .eml headers deterministically and detects SPF/DKIM/DMARC & domain spoofing", () => {
    const rawEml = [
      "From: HR Recruiter <hr@acme-verified.com>",
      "Return-Path: <bounce@phishing-relay.xyz>",
      "Reply-To: <recruiter.personal@gmail.com>",
      "Subject: Urgent Offer Confirmation",
      "Date: Mon, 01 Jun 2026 10:00:00 +0000",
      "Message-ID: <msg-123@phishing-relay.xyz>",
      "Received: from relay1.phishing-relay.xyz",
      "Received: from mail.unknown-host.net",
      "Authentication-Results: mx.google.com; spf=fail; dkim=fail; dmarc=fail",
      "",
      "Please send fee immediately.",
    ].join("\r\n");

    const parsed = parseEmlEvidence(Buffer.from(rawEml, "utf8"));
    expect(parsed.fromAddress).toBe("hr@acme-verified.com");
    expect(parsed.returnPathDomain).toBe("phishing-relay.xyz");
    expect(parsed.replyToDomain).toBe("gmail.com");
    expect(parsed.receivedHopCount).toBe(2);
    expect(parsed.spfResult).toBe("FAIL");
    expect(parsed.dkimResult).toBe("FAIL");
    expect(parsed.dmarcResult).toBe("FAIL");
    expect(parsed.anomalies.length).toBeGreaterThanOrEqual(5);
  });

  it("rejects empty, oversized, or headerless .eml files", () => {
    expect(() => parseEmlEvidence(Buffer.alloc(0))).toThrow(/empty/i);
    expect(() => parseEmlEvidence(Buffer.alloc(2 * 1024 * 1024 + 10, 65))).toThrow(/2 MB/i);
    expect(() => parseEmlEvidence(Buffer.from("plain text without headers"))).toThrow(/headers/i);
  });

  it("detects unlocked bundles and post-lock SHA-256 tampering", () => {
    const baseBundle: EvidenceBundleRecord = {
      manifestVersion: "1.0",
      bundleId: "eb_1",
      reportId: "fr_1",
      subjectCandidateUid: "cand-1",
      originalDocumentRef: "offers/cand-1/off-1/a.pdf",
      originalDocumentHash: "a".repeat(64),
      emlEvidenceRef: null,
      emlEvidenceHash: null,
      emlAnalysis: null,
      extractedInformation: null,
      forensicResults: null,
      ctcVerificationResults: null,
      companyGroundTruthAttestation: null,
      deterministicDifferences: [],
      qualifyingGrounds: ["VERIFIED_COMPANY_NON_ISSUED_OFFER"],
      nonQualifyingSignals: [],
      verificationStatus: "MISMATCH",
      createdAt: "2026-01-01T00:00:00.000Z",
      manifestSha256: null,
      locked: false,
      lockedAt: null,
      lockedByUid: null,
    };

    expect(() => verifyLockedEvidenceBundle(baseBundle)).toThrow(/locked/i);

    const hash = computeEvidenceManifestSha256(extractBundleManifest(baseBundle));
    const locked: EvidenceBundleRecord = {
      ...baseBundle,
      manifestSha256: hash,
      locked: true,
      lockedAt: "2026-01-01T00:01:00.000Z",
      lockedByUid: "pa-1",
    };

    expect(() => verifyLockedEvidenceBundle(locked)).not.toThrow();

    // Tamper post-lock -> hash mismatch error
    const tampered: EvidenceBundleRecord = {
      ...locked,
      originalDocumentHash: "b".repeat(64),
    };
    expect(() => verifyLockedEvidenceBundle(tampered)).toThrow(/hash mismatch/i);
  });

  it("never converts AI suspicion or editor metadata alone into qualifying blacklist grounds", () => {
    const report: FraudReportRecord = {
      id: "fr_ai_only",
      reporterUid: "hr-1",
      reporterRole: "HR",
      reporterCompanyId: "co-1",
      reportType: "FORGED_CANDIDATE_OFFER",
      subjectCandidateUid: "cand-1",
      subjectCandidateEmail: "cand@example.com",
      subjectCompanyId: null,
      suspiciousDomain: null,
      suspiciousRecruiterEmail: null,
      offerId: "off-1",
      emlStoragePath: null,
      emlSha256: null,
      emlAnalysis: null,
      companyAttestation: null,
      description: "Canva metadata looked suspicious",
      evidenceBundleId: null,
      status: "OPEN",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const suspiciousOffer = {
      id: "off-1",
      verdict: "SUSPICIOUS",
      forensicReport: {
        signals: [
          {
            code: "METADATA_DESIGN_TOOL",
            severity: "LOW",
            explanation: "Created in Canva",
            isConclusiveProof: false,
          },
        ],
      },
      ctcVerification: {
        sumCheckStatus: "MATCH",
        wordsVsNumbersStatus: "MATCH",
        groundTruthStatus: "UNAVAILABLE",
        groundTruthDiffs: [],
      },
      duplicateCheck: {
        conflictingSubmissionDetected: false,
      },
      ocrUsed: false,
      ocrError: null,
    } as unknown as OfferRecord;

    const evalResult = evaluateEvidenceQualifications({
      report,
      offer: suspiciousOffer,
      attestedCompany: null,
    });
    expect(evalResult.qualifyingGrounds).toEqual([]);
    expect(evalResult.nonQualifyingSignals).toContain("AI_SUSPICION_ONLY");
    expect(evalResult.nonQualifyingSignals).toContain("METADATA_ANOMALY_ONLY");
  });
});
