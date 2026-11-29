import { z } from "zod";

export const COMPANY_STATUSES = [
  "PENDING",
  "UNDER_REVIEW",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

export const INVITATION_STATUSES = ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const INVITE_TARGET_ROLES = ["HR", "COMPANY_ADMIN"] as const;
export type InviteTargetRole = (typeof INVITE_TARGET_ROLES)[number];

const BLOCKED_FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "mail.com",
  "zoho.com",
]);

const DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
}

export function isBlockedFreeEmailDomain(domain: string): boolean {
  return BLOCKED_FREE_EMAIL_DOMAINS.has(normalizeDomain(domain));
}

export function websiteMatchesDomain(websiteUrl: string, officialDomain: string): boolean {
  try {
    const parsed = new URL(websiteUrl);
    if (parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    const normDomain = normalizeDomain(officialDomain);
    return host === normDomain || host.endsWith(`.${normDomain}`);
  } catch {
    return false;
  }
}

export interface CompanyRecord {
  id: string;
  name: string;
  officialWebsite: string;
  officialDomain: string;
  supportingDetails: string;
  registrationId: string;
  applicantUid: string;
  applicantEmail: string;
  domainVerificationToken: string;
  domainVerified: boolean;
  domainVerifiedAt: string | null;
  status: CompanyStatus;
  reviewNotes: string | null;
  reviewedByUid: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HrInvitationRecord {
  id: string;
  companyId: string;
  companyName: string;
  invitedEmail: string;
  targetRole: InviteTargetRole;
  tokenHash: string;
  invitedByUid: string;
  status: InvitationStatus;
  expiresAt: string;
  acceptedByUid: string | null;
  acceptedAt: string | null;
  revokedByUid: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export const companyApplicationSchema = z
  .object({
    name: z.string().trim().min(2, "Company name must be at least 2 characters.").max(140),
    officialWebsite: z
      .string()
      .trim()
      .url("Official website must be a valid URL.")
      .refine((url) => url.startsWith("https://"), "Official website must use HTTPS."),
    officialDomain: z
      .string()
      .trim()
      .transform(normalizeDomain)
      .refine((domain) => DOMAIN_REGEX.test(domain), "Official domain must be a valid hostname.")
      .refine(
        (domain) => !isBlockedFreeEmailDomain(domain),
        "Public free email domains cannot be verified as corporate domains.",
      ),
    registrationId: z
      .string()
      .trim()
      .min(3, "Business registration identifier (CIN/EIN/Tax ID) is required.")
      .max(80),
    supportingDetails: z
      .string()
      .trim()
      .min(15, "Provide verification details (official registry, corporate contact, LinkedIn).")
      .max(2000),
  })
  .strict()
  .refine((data) => websiteMatchesDomain(data.officialWebsite, data.officialDomain), {
    path: ["officialWebsite"],
    message: "Official website hostname must match the declared official domain.",
  });

export const companyReviewSchema = z
  .object({
    decision: z.enum(["UNDER_REVIEW", "VERIFIED", "REJECTED", "SUSPENDED"]),
    reviewNotes: z.string().trim().min(3, "Review notes are required.").max(1000),
  })
  .strict();

export const createInviteSchema = z
  .object({
    email: z.string().trim().email("Valid invitee email is required.").toLowerCase(),
  })
  .strict();

export const provisionAdminSchema = z
  .object({
    email: z.string().trim().email("Valid administrator email is required.").toLowerCase(),
    mode: z.enum(["INVITE", "DIRECT_PROMOTE"]).default("INVITE"),
  })
  .strict();

export const acceptInviteSchema = z
  .object({
    token: z.string().trim().min(20, "Valid invitation token is required."),
  })
  .strict();

export const userStatusUpdateSchema = z
  .object({
    status: z.enum(["ACTIVE", "SUSPENDED"]),
    reason: z.string().trim().min(3, "Status change reason is required.").max(500),
  })
  .strict();
