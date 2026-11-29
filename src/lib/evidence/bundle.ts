import { ConflictError } from "@/lib/errors";
import { computeSha256Hex } from "@/lib/forensics/validation";
import type { CompanyRecord } from "@/types/company";
import type {
  EvidenceBundleManifest,
  EvidenceBundleRecord,
  FraudReportRecord,
  NonQualifyingSignal,
  QualifyingEvidenceGround,
} from "@/types/evidence";
import type { GroundTruthDiff, OfferRecord } from "@/types/offer";

export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const pairs = sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`);
  return `{${pairs.join(",")}}`;
}

export function extractBundleManifest(bundle: EvidenceBundleRecord): EvidenceBundleManifest {
  return {
    manifestVersion: bundle.manifestVersion,
    bundleId: bundle.bundleId,
    reportId: bundle.reportId,
    subjectCandidateUid: bundle.subjectCandidateUid,
    originalDocumentRef: bundle.originalDocumentRef,
    originalDocumentHash: bundle.originalDocumentHash,
    emlEvidenceRef: bundle.emlEvidenceRef,
    emlEvidenceHash: bundle.emlEvidenceHash,
    emlAnalysis: bundle.emlAnalysis,
    extractedInformation: bundle.extractedInformation,
    forensicResults: bundle.forensicResults,
    ctcVerificationResults: bundle.ctcVerificationResults,
    companyGroundTruthAttestation: bundle.companyGroundTruthAttestation,
    deterministicDifferences: bundle.deterministicDifferences,
    qualifyingGrounds: bundle.qualifyingGrounds,
    nonQualifyingSignals: bundle.nonQualifyingSignals,
    verificationStatus: bundle.verificationStatus,
    createdAt: bundle.createdAt,
  };
}

export function computeEvidenceManifestSha256(manifest: EvidenceBundleManifest): string {
  return computeSha256Hex(canonicalStringify(manifest));
}

export function verifyLockedEvidenceBundle(bundle: EvidenceBundleRecord): void {
  if (!bundle.locked || !bundle.manifestSha256 || !bundle.lockedAt || !bundle.lockedByUid) {
    throw new ConflictError(
      "CONFLICT",
      "Evidence Bundle must be cryptographically locked before any blacklist decision.",
    );
  }
  const recomputed = computeEvidenceManifestSha256(extractBundleManifest(bundle));
  if (recomputed !== bundle.manifestSha256) {
    throw new ConflictError(
      "EVIDENCE_HASH_MISMATCH",
      "Evidence Bundle integrity check failed: manifest SHA-256 hash mismatch detected.",
    );
  }
}

export function evaluateEvidenceQualifications(params: {
  report: FraudReportRecord;
  offer: OfferRecord | null;
  attestedCompany: CompanyRecord | null;
}): {
  qualifyingGrounds: QualifyingEvidenceGround[];
  nonQualifyingSignals: NonQualifyingSignal[];
  deterministicDifferences: GroundTruthDiff[];
} {
  const { report, offer, attestedCompany } = params;
  const qualifyingGrounds: QualifyingEvidenceGround[] = [];
  const nonQualifyingSignals: NonQualifyingSignal[] = [];
  const deterministicDifferences: GroundTruthDiff[] = [
    ...(offer?.ctcVerification.groundTruthDiffs ?? []),
  ];

  if (offer?.ctcVerification.sumCheckStatus === "MISMATCH") {
    deterministicDifferences.push({
      field: "ctcComponentSum",
      submitted: offer.ctcVerification.statedTotalCtc,
      expected: offer.ctcVerification.componentSum,
    });
  }
  if (offer?.ctcVerification.wordsVsNumbersStatus === "MISMATCH") {
    deterministicDifferences.push({
      field: "ctcWordsVsNumbers",
      submitted: offer.ctcVerification.statedTotalCtc,
      expected: offer.ctcVerification.parsedWordsAmount,
    });
  }

  const attestation = report.companyAttestation;
  if (attestation) {
    const companyVerified =
      attestedCompany !== null &&
      attestedCompany.status === "VERIFIED" &&
      attestation.companyStatusAtAttestation === "VERIFIED";

    if (!companyVerified) {
      nonQualifyingSignals.push("UNVERIFIED_COMPANY_ATTESTATION");
    } else {
      if (attestation.attestationType === "NON_ISSUED_OFFER") {
        qualifyingGrounds.push("VERIFIED_COMPANY_NON_ISSUED_OFFER");
      } else if (attestation.attestationType === "ALTERED_COMPENSATION") {
        if (
          attestation.expectedTotalCtc !== null &&
          offer?.extractedData?.statedTotalCtc !== null &&
          offer?.extractedData?.statedTotalCtc !== undefined &&
          attestation.expectedTotalCtc !== offer.extractedData.statedTotalCtc
        ) {
          deterministicDifferences.push({
            field: "attestedTotalCtc",
            submitted: offer.extractedData.statedTotalCtc,
            expected: attestation.expectedTotalCtc,
          });
        }
        if (deterministicDifferences.length > 0 || offer?.verdict === "MISMATCH") {
          qualifyingGrounds.push("VERIFIED_COMPANY_ALTERED_COMPENSATION");
        }
      } else if (attestation.attestationType === "FORGED_DOCUMENT") {
        qualifyingGrounds.push("VERIFIED_COMPANY_FORGED_DOCUMENT");
      }

      if (offer?.duplicateCheck.conflictingSubmissionDetected) {
        qualifyingGrounds.push("CRYPTOGRAPHIC_DUPLICATE_WITH_ATTESTATION");
      }
    }
  }

  // Explicitly track non-qualifying signals so UI and blacklist guard distinguish AI/metadata from hard proof
  if (offer) {
    if (offer.verdict === "SUSPICIOUS" && qualifyingGrounds.length === 0) {
      nonQualifyingSignals.push("AI_SUSPICION_ONLY");
    }
    const hasMetadataOnly = offer.forensicReport.signals.some(
      (s) => s.code === "METADATA_DESIGN_TOOL" || s.code === "METADATA_MODIFIED_AFTER_CREATE",
    );
    if (hasMetadataOnly && qualifyingGrounds.length === 0) {
      nonQualifyingSignals.push("METADATA_ANOMALY_ONLY");
    }
    if (offer.ocrUsed && offer.ocrError) {
      nonQualifyingSignals.push("OCR_LOW_CONFIDENCE");
    }
  }

  return {
    qualifyingGrounds: [...new Set(qualifyingGrounds)],
    nonQualifyingSignals: [...new Set(nonQualifyingSignals)],
    deterministicDifferences,
  };
}
