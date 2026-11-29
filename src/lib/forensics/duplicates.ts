import { computeSha256Hex } from "@/lib/forensics/validation";
import type { DuplicateCheckResult, NearDuplicateMatch, OfferRecord } from "@/types/offer";

const NEAR_DUPLICATE_THRESHOLD = 0.72;
const MAX_SHINGLES = 400;

export function normalizeTextForHash(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeNormalizedTextHash(text: string): string {
  const normalized = normalizeTextForHash(text);
  return computeSha256Hex(normalized);
}

export function buildTextShingles(text: string, shingleSize = 4): string[] {
  const words = normalizeTextForHash(text).split(" ").filter(Boolean);
  if (words.length < shingleSize) {
    return words.length > 0 ? [words.join(" ")] : [];
  }

  const unique = new Set<string>();
  for (let i = 0; i <= words.length - shingleSize; i += 1) {
    const slice = words.slice(i, i + shingleSize).join(" ");
    unique.add(computeSha256Hex(slice).slice(0, 16));
    if (unique.size >= MAX_SHINGLES) {
      break;
    }
  }
  return [...unique];
}

export function computeJaccardSimilarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(4));
}

export function analyzeDuplicates(params: {
  sha256: string;
  normalizedTextHash: string;
  textShingles: readonly string[];
  ownerUid: string;
  extractedCompanyName: string | null;
  exactHashMatches: readonly OfferRecord[];
  normalizedTextMatches: readonly OfferRecord[];
  candidatePoolOffers: readonly OfferRecord[];
}): DuplicateCheckResult {
  const exactOtherOrSelf = params.exactHashMatches[0] ?? null;
  const normalizedMatchIds = params.normalizedTextMatches.map((o) => o.id);

  const nearMatches: NearDuplicateMatch[] = [];
  let reusedTemplateDetected = false;
  let conflictingSubmissionDetected = false;

  const seenIds = new Set<string>();
  for (const existing of params.candidatePoolOffers) {
    if (seenIds.has(existing.id)) {
      continue;
    }
    seenIds.add(existing.id);

    const similarity = computeJaccardSimilarity(params.textShingles, existing.textShingles);
    const sameTextHash = existing.normalizedTextHash === params.normalizedTextHash;
    const isNear = sameTextHash || similarity >= NEAR_DUPLICATE_THRESHOLD;
    if (!isNear) {
      continue;
    }

    const differentOwner = existing.ownerUid !== params.ownerUid;
    const sameOwnerDifferentFile =
      existing.ownerUid === params.ownerUid && existing.sha256 !== params.sha256;
    const companyA = params.extractedCompanyName?.trim().toLowerCase() ?? null;
    const companyB = existing.extractedData?.companyName?.trim().toLowerCase() ?? null;
    const conflictingCompany = Boolean(companyA && companyB && companyA !== companyB);

    const conflicting = differentOwner || sameOwnerDifferentFile || conflictingCompany;
    if (differentOwner || conflictingCompany) {
      reusedTemplateDetected = true;
    }
    if (conflicting) {
      conflictingSubmissionDetected = true;
    }

    nearMatches.push({
      offerId: existing.id,
      ownerUid: existing.ownerUid,
      similarity: sameTextHash ? 1 : similarity,
      conflictingSubmission: conflicting,
      matchedCompanyName: existing.extractedData?.companyName ?? null,
    });
  }

  return {
    exactFileMatchOfferId: exactOtherOrSelf?.id ?? null,
    normalizedTextMatchOfferIds: normalizedMatchIds,
    nearDuplicateMatches: nearMatches,
    reusedTemplateDetected,
    conflictingSubmissionDetected,
  };
}
