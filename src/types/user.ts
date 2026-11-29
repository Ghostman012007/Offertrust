import { z } from "zod";

export const USER_ROLES = ["CANDIDATE", "HR", "COMPANY_ADMIN", "PLATFORM_ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SELF_ASSIGNABLE_ROLES = ["CANDIDATE", "HR"] as const;
export type SelfAssignableRole = (typeof SELF_ASSIGNABLE_ROLES)[number];

export const ACCOUNT_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ["NONE", "UNASSIGNED", "ACTIVE", "REVOKED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const userProfileSchema = z.object({
  uid: z.string().min(1),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  status: z.enum(ACCOUNT_STATUSES),
  emailVerified: z.boolean(),
  role: z.enum(USER_ROLES),
  companyId: z.string().min(1).nullable(),
  membershipStatus: z.enum(MEMBERSHIP_STATUSES),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type UserProfile = z.infer<typeof userProfileSchema>;

/**
 * Registration request payload accepted from authenticated Firebase Auth users.
 * Strict object rejects client-supplied status, companyId, or emailVerified overrides.
 */
export const registerPayloadSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
    role: z.string().trim().min(1, "Role is required."),
  })
  .strict();

export type RegisterPayload = z.infer<typeof registerPayloadSchema>;

export const sessionCreatePayloadSchema = z
  .object({
    idToken: z.string().trim().min(20, "Valid Firebase ID token is required."),
  })
  .strict();

export type SessionCreatePayload = z.infer<typeof sessionCreatePayloadSchema>;

export const profileUpdatePayloadSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
  })
  .strict();

export function isSelfAssignableRole(role: string): role is SelfAssignableRole {
  return (SELF_ASSIGNABLE_ROLES as readonly string[]).includes(role);
}
