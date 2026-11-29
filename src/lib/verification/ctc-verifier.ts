import type { CompanyRecord } from "@/types/company";
import type {
  CompanyGroundTruthOffer,
  CtcVerificationResult,
  DuplicateCheckResult,
  ExtractedOfferData,
  GroundTruthDiff,
  OfferVerdict,
  PdfForensicReport,
} from "@/types/offer";

const SMALL_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALES: Record<string, number> = {
  thousand: 1_000,
  thousands: 1_000,
  lakh: 100_000,
  lakhs: 100_000,
  lac: 100_000,
  lacs: 100_000,
  million: 1_000_000,
  millions: 1_000_000,
  crore: 10_000_000,
  crores: 10_000_000,
  billion: 1_000_000_000,
  billions: 1_000_000_000,
};

const IGNORED_NOISE_WORDS = new Set([
  "inr",
  "rs",
  "rupees",
  "rupee",
  "usd",
  "dollars",
  "dollar",
  "eur",
  "euros",
  "gbp",
  "pounds",
  "only",
  "and",
  "per",
  "annum",
  "year",
  "pa",
  "ctc",
]);

/**
 * Deterministic parser supporting Indian (Lakhs/Crores) and International (Thousand/Million)
 * written currency amounts as well as hybrid numeric-word expressions (e.g. "18.5 Lakhs").
 */
export function parseWrittenAmount(rawPhrase: string | null): number | null {
  if (!rawPhrase || !rawPhrase.trim()) {
    return null;
  }

  const cleaned = rawPhrase
    .toLowerCase()
    .replace(/,/g, "")
    .replace(/[^a-z0-9.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return null;
  }

  const tokens = cleaned.split(" ");
  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const token of tokens) {
    if (IGNORED_NOISE_WORDS.has(token)) {
      continue;
    }

    if (/^\d+(?:\.\d+)?$/.test(token)) {
      current += Number(token);
      matchedAny = true;
      continue;
    }

    if (token in SMALL_NUMBERS) {
      current += SMALL_NUMBERS[token] ?? 0;
      matchedAny = true;
      continue;
    }

    if (token in TENS) {
      current += TENS[token] ?? 0;
      matchedAny = true;
      continue;
    }

    if (token === "hundred" || token === "hundreds") {
      current = (current === 0 ? 1 : current) * 100;
      matchedAny = true;
      continue;
    }

    if (token in SCALES) {
      const scale = SCALES[token] ?? 1;
      total += (current === 0 ? 1 : current) * scale;
      current = 0;
      matchedAny = true;
    }
  }

  if (!matchedAny) {
    return null;
  }
  return Math.round(total + current);
}

function withinTolerance(a: number, b: number): boolean {
  const tolerance = Math.max(100, Math.max(Math.abs(a), Math.abs(b)) * 0.01);
  return Math.abs(a - b) <= tolerance;
}

export function verifyDeterministicCtc(params: {
  extracted: ExtractedOfferData | null;
  groundTruth: CompanyGroundTruthOffer | null;
  groundTruthCompany: CompanyRecord | null;
}): CtcVerificationResult {
  const { extracted, groundTruth, groundTruthCompany } = params;

  if (!extracted) {
    return {
      componentSum: null,
      statedTotalCtc: null,
      sumDiscrepancy: null,
      sumCheckStatus: "MISSING_VALUES",
      parsedWordsAmount: null,
      wordsVsNumbersStatus: "NOT_PRESENT",
      multiYearEquityInflationDetected: false,
      fixedTotal: null,
      variableTotal: null,
      statutoryPfStatus: "NOT_APPLICABLE",
      groundTruthStatus:
        groundTruthCompany && groundTruthCompany.status !== "VERIFIED"
          ? "COMPANY_UNVERIFIED"
          : "UNAVAILABLE",
      groundTruthDiffs: [],
    };
  }

  const base = extracted.baseSalary;
  const hra = extracted.hra ?? 0;
  const allowances = extracted.allowances ?? 0;
  const employerPf = extracted.employerPf ?? 0;
  const variable = extracted.variableCompensation ?? 0;
  const annualizedEquity =
    extracted.equityAnnualized ??
    (extracted.equityTotalGrant !== null && extracted.equityVestingYears !== null
      ? Math.round(extracted.equityTotalGrant / extracted.equityVestingYears)
      : 0);

  const hasGranularFixed =
    base !== null ||
    extracted.hra !== null ||
    extracted.allowances !== null ||
    extracted.employerPf !== null;

  const fixedTotal = hasGranularFixed
    ? (base ?? 0) + hra + allowances + employerPf
    : extracted.statedFixedCtc;

  const variableTotal = extracted.variableCompensation;

  const hasAnyComponent = fixedTotal !== null || variableTotal !== null || annualizedEquity > 0;
  const componentSum = hasAnyComponent
    ? Math.round((fixedTotal ?? 0) + (variableTotal ?? 0) + annualizedEquity)
    : null;

  const statedTotalCtc = extracted.statedTotalCtc;

  let sumCheckStatus: CtcVerificationResult["sumCheckStatus"] = "MISSING_VALUES";
  let sumDiscrepancy: number | null = null;
  if (componentSum !== null && statedTotalCtc !== null) {
    sumDiscrepancy = Math.round(statedTotalCtc - componentSum);
    sumCheckStatus = withinTolerance(componentSum, statedTotalCtc) ? "MATCH" : "MISMATCH";
  }

  let multiYearEquityInflationDetected = extracted.paymentPeriod === "MULTI_YEAR";
  if (
    !multiYearEquityInflationDetected &&
    extracted.equityTotalGrant !== null &&
    extracted.equityVestingYears !== null &&
    extracted.equityVestingYears > 1 &&
    statedTotalCtc !== null &&
    fixedTotal !== null
  ) {
    const annualSum =
      fixedTotal + variable + extracted.equityTotalGrant / extracted.equityVestingYears;
    const inflatedSum = fixedTotal + variable + extracted.equityTotalGrant;
    if (
      !withinTolerance(annualSum, statedTotalCtc) &&
      withinTolerance(inflatedSum, statedTotalCtc)
    ) {
      multiYearEquityInflationDetected = true;
    }
  }

  const parsedWordsAmount = parseWrittenAmount(extracted.totalCtcInWords);
  let wordsVsNumbersStatus: CtcVerificationResult["wordsVsNumbersStatus"] = "NOT_PRESENT";
  if (parsedWordsAmount !== null && statedTotalCtc !== null) {
    wordsVsNumbersStatus = withinTolerance(parsedWordsAmount, statedTotalCtc)
      ? "MATCH"
      : "MISMATCH";
  }

  let statutoryPfStatus: CtcVerificationResult["statutoryPfStatus"] = "NOT_APPLICABLE";
  if (
    extracted.employerPf !== null &&
    extracted.baseSalary !== null &&
    extracted.baseSalary > 0 &&
    extracted.currency === "INR"
  ) {
    // Standard statutory EPF employer contribution is <= 12-15% of Basic (flag extreme outliers > 25%)
    statutoryPfStatus =
      extracted.employerPf <= extracted.baseSalary * 0.25 ? "CONSISTENT" : "ANOMALY";
  }

  let groundTruthStatus: CtcVerificationResult["groundTruthStatus"] = "UNAVAILABLE";
  const groundTruthDiffs: GroundTruthDiff[] = [];

  if (groundTruthCompany && groundTruthCompany.status !== "VERIFIED") {
    groundTruthStatus = "COMPANY_UNVERIFIED";
  } else if (groundTruth && groundTruthCompany?.status === "VERIFIED") {
    if (
      extracted.roleTitle &&
      extracted.roleTitle.trim().toLowerCase() !== groundTruth.roleTitle.trim().toLowerCase()
    ) {
      groundTruthDiffs.push({
        field: "roleTitle",
        submitted: extracted.roleTitle,
        expected: groundTruth.roleTitle,
      });
    }
    if (extracted.currency !== groundTruth.currency) {
      groundTruthDiffs.push({
        field: "currency",
        submitted: extracted.currency,
        expected: groundTruth.currency,
      });
    }
    if (statedTotalCtc === null || !withinTolerance(statedTotalCtc, groundTruth.totalCtc)) {
      groundTruthDiffs.push({
        field: "totalCtc",
        submitted: statedTotalCtc,
        expected: groundTruth.totalCtc,
      });
    }
    if (
      extracted.baseSalary !== null &&
      !withinTolerance(extracted.baseSalary, groundTruth.baseSalary)
    ) {
      groundTruthDiffs.push({
        field: "baseSalary",
        submitted: extracted.baseSalary,
        expected: groundTruth.baseSalary,
      });
    }
    if (
      extracted.variableCompensation !== null &&
      !withinTolerance(extracted.variableCompensation, groundTruth.variableCtc)
    ) {
      groundTruthDiffs.push({
        field: "variableCompensation",
        submitted: extracted.variableCompensation,
        expected: groundTruth.variableCtc,
      });
    }

    groundTruthStatus = groundTruthDiffs.length === 0 ? "MATCH" : "MISMATCH";
  }

  return {
    componentSum,
    statedTotalCtc,
    sumDiscrepancy,
    sumCheckStatus,
    parsedWordsAmount,
    wordsVsNumbersStatus,
    multiYearEquityInflationDetected,
    fixedTotal,
    variableTotal,
    statutoryPfStatus,
    groundTruthStatus,
    groundTruthDiffs,
  };
}

export function computeOfferVerdict(params: {
  extracted: ExtractedOfferData | null;
  ctc: CtcVerificationResult;
  forensics: PdfForensicReport;
  duplicates: DuplicateCheckResult;
  extractionError: string | null;
  ocrError: string | null;
}): { verdict: OfferVerdict; reasons: string[] } {
  const { extracted, ctc, forensics, duplicates, extractionError, ocrError } = params;
  const reasons: string[] = [];

  if (!extracted) {
    if (ocrError) {
      reasons.push(`OCR fallback failed: ${ocrError}`);
    }
    if (extractionError) {
      reasons.push(`Structured extraction unavailable: ${extractionError}`);
    }
    if (reasons.length === 0) {
      reasons.push("Offer compensation data could not be extracted reliably.");
    }
    return { verdict: "UNVERIFIABLE", reasons };
  }

  if (ctc.groundTruthStatus === "MISMATCH") {
    reasons.push(
      `Submitted figures conflict with verified company ground-truth offer (${ctc.groundTruthDiffs.map((d) => d.field).join(", ")}).`,
    );
  }
  if (ctc.sumCheckStatus === "MISMATCH") {
    reasons.push(
      `Component sum (${ctc.componentSum}) disagrees with stated total CTC (${ctc.statedTotalCtc}).`,
    );
  }
  if (ctc.wordsVsNumbersStatus === "MISMATCH") {
    reasons.push(
      `Written CTC amount (${ctc.parsedWordsAmount}) does not match numeric total CTC (${ctc.statedTotalCtc}).`,
    );
  }

  if (reasons.length > 0) {
    return { verdict: "MISMATCH", reasons };
  }

  const highTamperSignals = forensics.signals.filter((s) => s.severity === "HIGH");
  const layoutSignals = forensics.signals.filter(
    (s) =>
      s.code === "MIXED_FONT_FAMILIES" ||
      s.code === "FONT_SIZE_ANOMALY" ||
      s.code === "BASELINE_MISALIGNMENT" ||
      s.code === "INCREMENTAL_UPDATES_DETECTED",
  );

  if (ctc.multiYearEquityInflationDetected) {
    reasons.push("Multi-year equity grant appears aggregated into single-year CTC.");
  }
  if (ctc.statutoryPfStatus === "ANOMALY") {
    reasons.push("Employer PF exceeds expected statutory ratio relative to base salary.");
  }
  if (duplicates.conflictingSubmissionDetected) {
    reasons.push("Document closely matches a conflicting submission or reused template.");
  }
  if (highTamperSignals.length > 0) {
    reasons.push(highTamperSignals.map((s) => s.explanation).join(" "));
  }
  if (layoutSignals.length >= 2) {
    reasons.push(
      "Multiple layout/structural signals detected across numeric compensation lines (investigative signal only).",
    );
  }

  if (reasons.length > 0) {
    return { verdict: "SUSPICIOUS", reasons };
  }

  if (ctc.groundTruthStatus === "MATCH" && ctc.sumCheckStatus === "MATCH") {
    reasons.push(
      "Deterministic CTC checks passed and values match the participating VERIFIED company's ground-truth record.",
    );
    return { verdict: "VERIFIED", reasons };
  }

  if (ctc.sumCheckStatus === "MISSING_VALUES") {
    reasons.push("Essential CTC breakdown or total values are missing.");
  }
  if (ctc.groundTruthStatus === "COMPANY_UNVERIFIED") {
    reasons.push("Issuing company has not completed Platform Admin verification.");
  } else if (ctc.groundTruthStatus === "UNAVAILABLE") {
    reasons.push(
      "Deterministic math passed without tampering flags, but no participating-company ground-truth record was available to confirm authenticity.",
    );
  }

  return { verdict: "UNVERIFIABLE", reasons };
}
