import { ValidationError } from "@/lib/errors";
import { isBlockedFreeEmailDomain } from "@/types/company";
import type { EmlAnalysisResult } from "@/types/evidence";

export const MAX_EML_BYTES = 2 * 1024 * 1024; // 2 MB

function extractEmailAddress(headerValue: string | null): string | null {
  if (!headerValue) {
    return null;
  }
  const angleMatch = /<([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})>/.exec(headerValue);
  if (angleMatch?.[1]) {
    return angleMatch[1].toLowerCase();
  }
  const bareMatch = /\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/.exec(headerValue);
  return bareMatch?.[1] ? bareMatch[1].toLowerCase() : null;
}

function extractDomain(email: string | null): string | null {
  if (!email) {
    return null;
  }
  const atIndex = email.indexOf("@");
  return atIndex > 0 ? email.slice(atIndex + 1).toLowerCase() : null;
}

function parseAuthMechanism(
  authHeader: string,
  mechanism: "spf" | "dkim" | "dmarc",
): "PASS" | "FAIL" | "SOFTFAIL" | "NONE" {
  const regex = new RegExp(
    `${mechanism}\\s*=\\s*(pass|fail|softfail|temperror|permerror|none)`,
    "i",
  );
  const match = regex.exec(authHeader);
  if (!match?.[1]) {
    return "NONE";
  }
  const val = match[1].toLowerCase();
  if (val === "pass") {
    return "PASS";
  }
  if (val === "softfail") {
    return "SOFTFAIL";
  }
  if (val === "fail" || val === "permerror") {
    return "FAIL";
  }
  return "NONE";
}

/**
 * Deterministically parses RFC-5322 email headers from raw .eml bytes without executing HTML/scripts.
 */
export function parseEmlEvidence(bytes: Buffer): EmlAnalysisResult {
  if (bytes.byteLength === 0) {
    throw new ValidationError("Uploaded .eml file is empty.");
  }
  if (bytes.byteLength > MAX_EML_BYTES) {
    throw new ValidationError("Uploaded .eml file exceeds the 2 MB limit.");
  }

  const rawText = bytes.toString("utf8");
  const headerBoundary = rawText.search(/\r?\n\r?\n/);
  const headerSection = headerBoundary >= 0 ? rawText.slice(0, headerBoundary) : rawText;

  // Unfold RFC-5322 multi-line headers
  const unfolded = headerSection.replace(/\r?\n([ \t]+)/g, " ");
  const lines = unfolded.split(/\r?\n/).filter((l) => l.includes(":"));

  if (lines.length === 0) {
    throw new ValidationError("Invalid .eml file: missing RFC-5322 email headers.");
  }

  const headers = new Map<string, string[]>();
  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) {
      continue;
    }
    const name = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    const list = headers.get(name) ?? [];
    list.push(val);
    headers.set(name, list);
  }

  const fromRaw = headers.get("from")?.[0] ?? null;
  if (!fromRaw && !headers.get("subject")?.[0]) {
    throw new ValidationError("Invalid .eml evidence: missing required From or Subject header.");
  }

  const returnPathRaw = headers.get("return-path")?.[0] ?? null;
  const replyToRaw = headers.get("reply-to")?.[0] ?? null;
  const authResultsCombined = [
    ...(headers.get("authentication-results") ?? []),
    ...(headers.get("received-spf") ?? []),
  ].join(" ; ");

  const fromAddress = extractEmailAddress(fromRaw);
  const fromDomain = extractDomain(fromAddress);
  const returnPathAddress = extractEmailAddress(returnPathRaw);
  const returnPathDomain = extractDomain(returnPathAddress);
  const replyToAddress = extractEmailAddress(replyToRaw);
  const replyToDomain = extractDomain(replyToAddress);

  const spfResult = parseAuthMechanism(authResultsCombined, "spf");
  const dkimRaw = parseAuthMechanism(authResultsCombined, "dkim");
  const dkimResult = dkimRaw === "SOFTFAIL" ? "FAIL" : dkimRaw;
  const dmarcRaw = parseAuthMechanism(authResultsCombined, "dmarc");
  const dmarcResult = dmarcRaw === "SOFTFAIL" ? "FAIL" : dmarcRaw;

  const anomalies: string[] = [];
  if (fromDomain && returnPathDomain && fromDomain !== returnPathDomain) {
    anomalies.push(
      `RETURN_PATH_DOMAIN_MISMATCH: From domain (${fromDomain}) differs from Return-Path (${returnPathDomain}).`,
    );
  }
  if (fromDomain && replyToDomain && fromDomain !== replyToDomain) {
    anomalies.push(
      `REPLY_TO_DOMAIN_MISMATCH: From domain (${fromDomain}) differs from Reply-To (${replyToDomain}).`,
    );
  }
  if (spfResult === "FAIL" || spfResult === "SOFTFAIL") {
    anomalies.push(`SPF_${spfResult}: Sender IP failed SPF verification.`);
  }
  if (dkimResult === "FAIL") {
    anomalies.push("DKIM_FAIL: Cryptographic DKIM signature check failed.");
  }
  if (dmarcResult === "FAIL") {
    anomalies.push("DMARC_FAIL: Message failed DMARC alignment.");
  }
  if (fromDomain && isBlockedFreeEmailDomain(fromDomain)) {
    anomalies.push(`FREE_EMAIL_RECRUITER_DOMAIN: Sent from consumer webmail (${fromDomain}).`);
  }

  return {
    fromAddress,
    fromDomain,
    returnPathAddress,
    returnPathDomain,
    replyToAddress,
    replyToDomain,
    subject: headers.get("subject")?.[0] ?? null,
    date: headers.get("date")?.[0] ?? null,
    messageId: headers.get("message-id")?.[0] ?? null,
    receivedHopCount: headers.get("received")?.length ?? 0,
    spfResult,
    dkimResult,
    dmarcResult,
    anomalies,
  };
}
