import { randomUUID } from "node:crypto";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { getServerEnv } from "@/lib/env";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import type { CompanyRecord, CompanyStatus, HrInvitationRecord } from "@/types/company";
import type { ConsentAccessLog, ConsentField, ConsentRequestRecord } from "@/types/consent";
import type {
  BlacklistAppealRecord,
  BlacklistRecord,
  CandidateNotification,
  EvidenceBundleRecord,
  FraudReportRecord,
} from "@/types/evidence";
import type { CompanyGroundTruthOffer, ExtractedOfferData, OfferRecord } from "@/types/offer";
import type { UserProfile } from "@/types/user";

export interface DecodedAuthToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

export interface AuthRecordSummary {
  uid: string;
  email?: string;
  emailVerified: boolean;
  disabled: boolean;
}

export interface SecurityAuditEvent {
  actorUid: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  outcome: "SUCCESS" | "DENIED";
  metadata?: Record<string, string | number | boolean | null>;
  timestamp: string;
}

export interface AuthAdminGateway {
  verifyIdToken(idToken: string, checkRevoked?: boolean): Promise<DecodedAuthToken>;
  verifySessionCookie(sessionCookie: string, checkRevoked?: boolean): Promise<DecodedAuthToken>;
  createSessionCookie(idToken: string, expiresInMs: number): Promise<string>;
  revokeRefreshTokens(uid: string): Promise<void>;
  setCustomUserClaims(uid: string, claims: Record<string, unknown>): Promise<void>;
  getAuthUser(uid: string): Promise<AuthRecordSummary>;
  setAuthUserDisabled(uid: string, disabled: boolean): Promise<void>;
}

export interface UserStoreGateway {
  getUserProfile(uid: string): Promise<UserProfile | null>;
  getUserByEmail(email: string): Promise<UserProfile | null>;
  listUsersByCompany(companyId: string): Promise<UserProfile[]>;
  listUsers(limit?: number): Promise<UserProfile[]>;
  createUserProfile(profile: UserProfile): Promise<void>;
  updateUserProfile(uid: string, updates: Partial<UserProfile>): Promise<void>;
  recordSecurityAuditEvent(event: SecurityAuditEvent): Promise<void>;
}

export interface CompanyStoreGateway {
  createCompany(company: CompanyRecord): Promise<void>;
  getCompanyById(companyId: string): Promise<CompanyRecord | null>;
  getCompanyByDomain(officialDomain: string): Promise<CompanyRecord | null>;
  listCompanies(status?: CompanyStatus): Promise<CompanyRecord[]>;
  updateCompany(companyId: string, updates: Partial<CompanyRecord>): Promise<void>;
  createInvitation(invite: HrInvitationRecord): Promise<void>;
  getInvitationById(inviteId: string): Promise<HrInvitationRecord | null>;
  getInvitationByTokenHash(tokenHash: string): Promise<HrInvitationRecord | null>;
  listInvitationsByCompany(companyId: string): Promise<HrInvitationRecord[]>;
  updateInvitation(inviteId: string, updates: Partial<HrInvitationRecord>): Promise<void>;
}

export interface ExtractionCacheEntry {
  cacheKey: string;
  sha256: string;
  pipelineVersion: string;
  extractedData: ExtractedOfferData;
  ocrText: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface StorageGateway {
  uploadPrivateFile(storagePath: string, bytes: Buffer, contentType: string): Promise<void>;
  downloadPrivateFile(storagePath: string): Promise<Buffer>;
}

export interface OfferStoreGateway {
  createOffer(offer: OfferRecord): Promise<void>;
  getOfferById(offerId: string): Promise<OfferRecord | null>;
  listOffersByOwner(ownerUid: string, limit?: number, offset?: number): Promise<OfferRecord[]>;
  findOffersBySha256(sha256: string): Promise<OfferRecord[]>;
  findOffersByNormalizedTextHash(normalizedTextHash: string): Promise<OfferRecord[]>;
  listRecentOffers(limit?: number): Promise<OfferRecord[]>;
  createCompanyGroundTruthOffer(record: CompanyGroundTruthOffer): Promise<void>;
  listCompanyGroundTruthOffers(companyId: string): Promise<CompanyGroundTruthOffer[]>;
  findCompanyGroundTruthMatch(params: {
    offerCode: string;
    candidateEmailHash: string;
  }): Promise<CompanyGroundTruthOffer | null>;
  getCachedExtraction(cacheKey: string): Promise<ExtractionCacheEntry | null>;
  setCachedExtraction(entry: ExtractionCacheEntry): Promise<void>;
}

export interface ConsentStoreGateway {
  createConsentRequest(record: ConsentRequestRecord): Promise<void>;
  getConsentRequestById(requestId: string): Promise<ConsentRequestRecord | null>;
  listConsentRequestsForCandidate(candidateUid: string): Promise<ConsentRequestRecord[]>;
  listConsentRequestsForCompany(companyId: string): Promise<ConsentRequestRecord[]>;
  findDuplicateConsentRequest(params: {
    offerId: string;
    requesterUid: string;
    companyId: string;
  }): Promise<ConsentRequestRecord | null>;
  updateConsentRequest(requestId: string, updates: Partial<ConsentRequestRecord>): Promise<void>;
  verifyActiveConsentAndRecordAudit(params: {
    requestId: string;
    offerId: string;
    requesterUid: string;
    companyId: string;
    requestedReadFields: ConsentField[] | null;
    accessPurpose: string;
  }): Promise<{ grant: ConsentRequestRecord; fieldsViewed: ConsentField[] }>;
  recordConsentAccessAudit(log: ConsentAccessLog): Promise<void>;
  listConsentAccessLogsForCandidate(candidateUid: string): Promise<ConsentAccessLog[]>;
}

export interface EvidenceStoreGateway {
  createFraudReport(report: FraudReportRecord): Promise<void>;
  getFraudReportById(reportId: string): Promise<FraudReportRecord | null>;
  listFraudReports(limit?: number): Promise<FraudReportRecord[]>;
  listFraudReportsByReporter(reporterUid: string): Promise<FraudReportRecord[]>;
  updateFraudReport(reportId: string, updates: Partial<FraudReportRecord>): Promise<void>;
  createEvidenceBundle(bundle: EvidenceBundleRecord): Promise<void>;
  getEvidenceBundleById(bundleId: string): Promise<EvidenceBundleRecord | null>;
  listEvidenceBundles(limit?: number): Promise<EvidenceBundleRecord[]>;
  updateEvidenceBundle(bundleId: string, updates: Partial<EvidenceBundleRecord>): Promise<void>;
  lockEvidenceBundle(params: {
    bundleId: string;
    manifestSha256: string;
    lockedByUid: string;
    lockedAt: string;
  }): Promise<EvidenceBundleRecord>;
  createBlacklistRecord(record: BlacklistRecord): Promise<void>;
  getBlacklistRecordById(recordId: string): Promise<BlacklistRecord | null>;
  listBlacklistRecordsByCandidate(candidateUid: string): Promise<BlacklistRecord[]>;
  listBlacklistRecords(limit?: number): Promise<BlacklistRecord[]>;
  updateBlacklistRecord(recordId: string, updates: Partial<BlacklistRecord>): Promise<void>;
  createAppeal(appeal: BlacklistAppealRecord): Promise<void>;
  getAppealById(appealId: string): Promise<BlacklistAppealRecord | null>;
  listAppealsByCandidate(candidateUid: string): Promise<BlacklistAppealRecord[]>;
  listAppeals(limit?: number): Promise<BlacklistAppealRecord[]>;
  updateAppeal(appealId: string, updates: Partial<BlacklistAppealRecord>): Promise<void>;
  createNotification(notification: CandidateNotification): Promise<void>;
  listNotificationsForUser(recipientUid: string): Promise<CandidateNotification[]>;
}

export interface ServerGateways {
  auth: AuthAdminGateway;
  users: UserStoreGateway;
  companies: CompanyStoreGateway;
  storage: StorageGateway;
  offers: OfferStoreGateway;
  consent: ConsentStoreGateway;
  evidence: EvidenceStoreGateway;
}

let cachedAdminApp: App | null = null;

function assertServerSide(): void {
  if (typeof window !== "undefined") {
    throw new Error("Security violation: Firebase Admin SDK cannot run in browser context.");
  }
}

export function getFirebaseAdminApp(): App {
  assertServerSide();
  if (cachedAdminApp) {
    return cachedAdminApp;
  }
  const existing = getApps()[0];
  if (existing) {
    cachedAdminApp = existing;
    return existing;
  }
  const env = getServerEnv();
  cachedAdminApp = initializeApp({
    credential: cert({
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY,
    }),
    storageBucket: env.FIREBASE_STORAGE_BUCKET,
  });
  return cachedAdminApp;
}

export function getFirebaseAdminAuth(): Auth {
  return getAuth(getFirebaseAdminApp());
}

export function getFirebaseAdminDb(): Firestore {
  return getFirestore(getFirebaseAdminApp());
}

export function mapFirebaseAdminTokenError(error: unknown): UnauthorizedError | ForbiddenError {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (code === "auth/user-disabled") {
    return new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
  }
  if (
    code === "auth/id-token-expired" ||
    code === "auth/session-cookie-expired" ||
    code === "auth/id-token-revoked" ||
    code === "auth/session-cookie-revoked"
  ) {
    return new UnauthorizedError(
      "SESSION_EXPIRED",
      "Your session has expired. Please sign in again.",
    );
  }
  return new UnauthorizedError("INVALID_TOKEN", "Invalid or malformed authentication credentials.");
}

export function createFirebaseServerGateways(): ServerGateways {
  assertServerSide();
  const adminAuth = getFirebaseAdminAuth();
  const db = getFirebaseAdminDb();

  const auth: AuthAdminGateway = {
    async verifyIdToken(idToken: string, checkRevoked = true): Promise<DecodedAuthToken> {
      try {
        const decoded = await adminAuth.verifyIdToken(idToken, checkRevoked);
        return {
          uid: decoded.uid,
          email: decoded.email,
          emailVerified: Boolean(decoded.email_verified),
          name: typeof decoded.name === "string" ? decoded.name : undefined,
        };
      } catch (error) {
        throw mapFirebaseAdminTokenError(error);
      }
    },

    async verifySessionCookie(
      sessionCookie: string,
      checkRevoked = true,
    ): Promise<DecodedAuthToken> {
      try {
        const decoded = await adminAuth.verifySessionCookie(sessionCookie, checkRevoked);
        return {
          uid: decoded.uid,
          email: decoded.email,
          emailVerified: Boolean(decoded.email_verified),
          name: typeof decoded.name === "string" ? decoded.name : undefined,
        };
      } catch (error) {
        throw mapFirebaseAdminTokenError(error);
      }
    },

    async createSessionCookie(idToken: string, expiresInMs: number): Promise<string> {
      try {
        return await adminAuth.createSessionCookie(idToken, { expiresIn: expiresInMs });
      } catch (error) {
        throw mapFirebaseAdminTokenError(error);
      }
    },

    async revokeRefreshTokens(uid: string): Promise<void> {
      await adminAuth.revokeRefreshTokens(uid);
    },

    async setCustomUserClaims(uid: string, claims: Record<string, unknown>): Promise<void> {
      await adminAuth.setCustomUserClaims(uid, claims);
    },

    async getAuthUser(uid: string): Promise<AuthRecordSummary> {
      const record = await adminAuth.getUser(uid);
      return {
        uid: record.uid,
        email: record.email,
        emailVerified: record.emailVerified,
        disabled: record.disabled,
      };
    },

    async setAuthUserDisabled(uid: string, disabled: boolean): Promise<void> {
      await adminAuth.updateUser(uid, { disabled });
    },
  };

  const users: UserStoreGateway = {
    async getUserProfile(uid: string): Promise<UserProfile | null> {
      const snapshot = await db.collection("users").doc(uid).get();
      if (!snapshot.exists) {
        return null;
      }
      return snapshot.data() as UserProfile;
    },

    async getUserByEmail(email: string): Promise<UserProfile | null> {
      const snap = await db
        .collection("users")
        .where("email", "==", email.trim().toLowerCase())
        .limit(1)
        .get();
      const doc = snap.docs[0];
      return doc ? (doc.data() as UserProfile) : null;
    },

    async listUsersByCompany(companyId: string): Promise<UserProfile[]> {
      const snap = await db.collection("users").where("companyId", "==", companyId).get();
      return snap.docs.map((doc) => doc.data() as UserProfile);
    },

    async listUsers(limit = 50): Promise<UserProfile[]> {
      const snap = await db.collection("users").limit(limit).get();
      return snap.docs.map((doc) => doc.data() as UserProfile);
    },

    async createUserProfile(profile: UserProfile): Promise<void> {
      await db.collection("users").doc(profile.uid).create(profile);
    },

    async updateUserProfile(uid: string, updates: Partial<UserProfile>): Promise<void> {
      await db.collection("users").doc(uid).update(updates);
    },

    async recordSecurityAuditEvent(event: SecurityAuditEvent): Promise<void> {
      await db.collection("auditLogs").add(event);
    },
  };

  const companies: CompanyStoreGateway = {
    async createCompany(company: CompanyRecord): Promise<void> {
      await db.collection("companies").doc(company.id).create(company);
    },

    async getCompanyById(companyId: string): Promise<CompanyRecord | null> {
      const doc = await db.collection("companies").doc(companyId).get();
      return doc.exists ? (doc.data() as CompanyRecord) : null;
    },

    async getCompanyByDomain(officialDomain: string): Promise<CompanyRecord | null> {
      const snap = await db
        .collection("companies")
        .where("officialDomain", "==", officialDomain.trim().toLowerCase())
        .limit(1)
        .get();
      const doc = snap.docs[0];
      return doc ? (doc.data() as CompanyRecord) : null;
    },

    async listCompanies(status?: CompanyStatus): Promise<CompanyRecord[]> {
      const base = db.collection("companies");
      const snap = status
        ? await base.where("status", "==", status).limit(100).get()
        : await base.limit(100).get();
      return snap.docs.map((doc) => doc.data() as CompanyRecord);
    },

    async updateCompany(companyId: string, updates: Partial<CompanyRecord>): Promise<void> {
      await db.collection("companies").doc(companyId).update(updates);
    },

    async createInvitation(invite: HrInvitationRecord): Promise<void> {
      await db.collection("hrInvitations").doc(invite.id).create(invite);
    },

    async getInvitationById(inviteId: string): Promise<HrInvitationRecord | null> {
      const doc = await db.collection("hrInvitations").doc(inviteId).get();
      return doc.exists ? (doc.data() as HrInvitationRecord) : null;
    },

    async getInvitationByTokenHash(tokenHash: string): Promise<HrInvitationRecord | null> {
      const snap = await db
        .collection("hrInvitations")
        .where("tokenHash", "==", tokenHash)
        .limit(1)
        .get();
      const doc = snap.docs[0];
      return doc ? (doc.data() as HrInvitationRecord) : null;
    },

    async listInvitationsByCompany(companyId: string): Promise<HrInvitationRecord[]> {
      const snap = await db.collection("hrInvitations").where("companyId", "==", companyId).get();
      return snap.docs.map((doc) => doc.data() as HrInvitationRecord);
    },

    async updateInvitation(inviteId: string, updates: Partial<HrInvitationRecord>): Promise<void> {
      await db.collection("hrInvitations").doc(inviteId).update(updates);
    },
  };

  const bucket = getStorage(getFirebaseAdminApp()).bucket();
  const storage: StorageGateway = {
    async uploadPrivateFile(
      storagePath: string,
      bytes: Buffer,
      contentType: string,
    ): Promise<void> {
      const file = bucket.file(storagePath);
      await file.save(bytes, {
        resumable: false,
        metadata: {
          contentType,
          cacheControl: "private, no-store",
        },
      });
    },

    async downloadPrivateFile(storagePath: string): Promise<Buffer> {
      const [contents] = await bucket.file(storagePath).download();
      return contents;
    },
  };

  const offers: OfferStoreGateway = {
    async createOffer(offer: OfferRecord): Promise<void> {
      await db.collection("offers").doc(offer.id).create(offer);
    },

    async getOfferById(offerId: string): Promise<OfferRecord | null> {
      const doc = await db.collection("offers").doc(offerId).get();
      return doc.exists ? (doc.data() as OfferRecord) : null;
    },

    async listOffersByOwner(ownerUid: string, limit = 25, offset = 0): Promise<OfferRecord[]> {
      const snap = await db
        .collection("offers")
        .where("ownerUid", "==", ownerUid)
        .limit(limit + offset)
        .get();
      const sorted = snap.docs
        .map((d) => d.data() as OfferRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return sorted.slice(offset, offset + limit);
    },

    async findOffersBySha256(sha256: string): Promise<OfferRecord[]> {
      const snap = await db.collection("offers").where("sha256", "==", sha256).limit(20).get();
      return snap.docs.map((d) => d.data() as OfferRecord);
    },

    async findOffersByNormalizedTextHash(normalizedTextHash: string): Promise<OfferRecord[]> {
      const snap = await db
        .collection("offers")
        .where("normalizedTextHash", "==", normalizedTextHash)
        .limit(20)
        .get();
      return snap.docs.map((d) => d.data() as OfferRecord);
    },

    async listRecentOffers(limit = 50): Promise<OfferRecord[]> {
      const snap = await db.collection("offers").limit(limit).get();
      return snap.docs.map((d) => d.data() as OfferRecord);
    },

    async createCompanyGroundTruthOffer(record: CompanyGroundTruthOffer): Promise<void> {
      await db.collection("companyOffers").doc(record.id).create(record);
    },

    async listCompanyGroundTruthOffers(companyId: string): Promise<CompanyGroundTruthOffer[]> {
      const snap = await db
        .collection("companyOffers")
        .where("companyId", "==", companyId)
        .limit(100)
        .get();
      return snap.docs.map((d) => d.data() as CompanyGroundTruthOffer);
    },

    async findCompanyGroundTruthMatch(params: {
      offerCode: string;
      candidateEmailHash: string;
    }): Promise<CompanyGroundTruthOffer | null> {
      const snap = await db
        .collection("companyOffers")
        .where("offerCode", "==", params.offerCode.trim())
        .where("candidateEmailHash", "==", params.candidateEmailHash)
        .limit(1)
        .get();
      const doc = snap.docs[0];
      return doc ? (doc.data() as CompanyGroundTruthOffer) : null;
    },

    async getCachedExtraction(cacheKey: string): Promise<ExtractionCacheEntry | null> {
      const doc = await db.collection("analysisCache").doc(cacheKey).get();
      if (!doc.exists) {
        return null;
      }
      const entry = doc.data() as ExtractionCacheEntry;
      if (new Date(entry.expiresAt).getTime() <= Date.now()) {
        return null;
      }
      return entry;
    },

    async setCachedExtraction(entry: ExtractionCacheEntry): Promise<void> {
      await db.collection("analysisCache").doc(entry.cacheKey).set(entry);
    },
  };

  const consent: ConsentStoreGateway = {
    async createConsentRequest(record: ConsentRequestRecord): Promise<void> {
      await db.collection("consentRequests").doc(record.id).create(record);
    },

    async getConsentRequestById(requestId: string): Promise<ConsentRequestRecord | null> {
      const doc = await db.collection("consentRequests").doc(requestId).get();
      return doc.exists ? (doc.data() as ConsentRequestRecord) : null;
    },

    async listConsentRequestsForCandidate(candidateUid: string): Promise<ConsentRequestRecord[]> {
      const snap = await db
        .collection("consentRequests")
        .where("candidateUid", "==", candidateUid)
        .limit(100)
        .get();
      return snap.docs
        .map((d) => d.data() as ConsentRequestRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async listConsentRequestsForCompany(companyId: string): Promise<ConsentRequestRecord[]> {
      const snap = await db
        .collection("consentRequests")
        .where("companyId", "==", companyId)
        .limit(100)
        .get();
      return snap.docs
        .map((d) => d.data() as ConsentRequestRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async findDuplicateConsentRequest(params: {
      offerId: string;
      requesterUid: string;
      companyId: string;
    }): Promise<ConsentRequestRecord | null> {
      const snap = await db
        .collection("consentRequests")
        .where("offerId", "==", params.offerId)
        .where("requesterUid", "==", params.requesterUid)
        .where("companyId", "==", params.companyId)
        .limit(20)
        .get();
      const nowMs = Date.now();
      for (const doc of snap.docs) {
        const rec = doc.data() as ConsentRequestRecord;
        const activeStatus =
          rec.status === "PENDING" || rec.status === "APPROVED" || rec.status === "PARTIAL";
        const notExpired = new Date(rec.expiresAt).getTime() > nowMs;
        if (activeStatus && !rec.revokedAt && notExpired) {
          return rec;
        }
      }
      return null;
    },

    async updateConsentRequest(
      requestId: string,
      updates: Partial<ConsentRequestRecord>,
    ): Promise<void> {
      await db.collection("consentRequests").doc(requestId).update(updates);
    },

    async verifyActiveConsentAndRecordAudit(params: {
      requestId: string;
      offerId: string;
      requesterUid: string;
      companyId: string;
      requestedReadFields: ConsentField[] | null;
      accessPurpose: string;
    }): Promise<{ grant: ConsentRequestRecord; fieldsViewed: ConsentField[] }> {
      return db.runTransaction(async (tx) => {
        const grantRef = db.collection("consentRequests").doc(params.requestId);
        const grantSnap = await tx.get(grantRef);
        if (!grantSnap.exists) {
          throw new ForbiddenError("FORBIDDEN", "Consent request not found.");
        }
        const grant = grantSnap.data() as ConsentRequestRecord;
        const now = new Date().toISOString();

        if (grant.offerId !== params.offerId) {
          throw new ForbiddenError("FORBIDDEN", "Consent does not apply to this offer.");
        }
        if (grant.companyId !== params.companyId || grant.requesterUid !== params.requesterUid) {
          throw new ForbiddenError(
            "FORBIDDEN",
            "Consent grant belongs to a different HR requester or company.",
          );
        }
        if (grant.revokedAt !== null || grant.status === "REVOKED") {
          throw new ForbiddenError("FORBIDDEN", "Candidate has revoked consent for this offer.");
        }
        if (grant.status !== "APPROVED" && grant.status !== "PARTIAL") {
          throw new ForbiddenError(
            "FORBIDDEN",
            `Consent is not active (current status: ${grant.status}).`,
          );
        }
        if (new Date(grant.expiresAt).getTime() <= Date.now()) {
          tx.update(grantRef, { status: "EXPIRED", updatedAt: now });
          throw new ForbiddenError("FORBIDDEN", "Consent grant has expired.");
        }

        const fieldsViewed = params.requestedReadFields ?? grant.approvedFields;
        const unapproved = fieldsViewed.filter((f) => !grant.approvedFields.includes(f));
        if (unapproved.length > 0 || fieldsViewed.length === 0) {
          throw new ForbiddenError(
            "FORBIDDEN",
            `Requested field(s) not approved by candidate: ${unapproved.join(", ")}`,
          );
        }

        const logId = `cal_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const auditLog: ConsentAccessLog = {
          id: logId,
          requestId: grant.id,
          offerId: grant.offerId,
          candidateUid: grant.candidateUid,
          requesterUid: grant.requesterUid,
          requesterEmail: grant.requesterEmail,
          companyId: grant.companyId,
          companyName: grant.companyName,
          requestedFields: grant.requestedFields,
          approvedFields: grant.approvedFields,
          decision: grant.status,
          fieldsViewed,
          accessPurpose: params.accessPurpose,
          outcome: "SUCCESS",
          expiresAt: grant.expiresAt,
          revokedAt: grant.revokedAt,
          timestamp: now,
        };
        tx.create(db.collection("consentAccessLogs").doc(logId), auditLog);
        return { grant, fieldsViewed };
      });
    },

    async recordConsentAccessAudit(log: ConsentAccessLog): Promise<void> {
      await db.collection("consentAccessLogs").doc(log.id).create(log);
    },

    async listConsentAccessLogsForCandidate(candidateUid: string): Promise<ConsentAccessLog[]> {
      const snap = await db
        .collection("consentAccessLogs")
        .where("candidateUid", "==", candidateUid)
        .limit(100)
        .get();
      return snap.docs
        .map((d) => d.data() as ConsentAccessLog)
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    },
  };

  const evidence: EvidenceStoreGateway = {
    async createFraudReport(report: FraudReportRecord): Promise<void> {
      await db.collection("fraudReports").doc(report.id).create(report);
    },

    async getFraudReportById(reportId: string): Promise<FraudReportRecord | null> {
      const doc = await db.collection("fraudReports").doc(reportId).get();
      return doc.exists ? (doc.data() as FraudReportRecord) : null;
    },

    async listFraudReports(limit = 100): Promise<FraudReportRecord[]> {
      const snap = await db.collection("fraudReports").limit(limit).get();
      return snap.docs
        .map((d) => d.data() as FraudReportRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async listFraudReportsByReporter(reporterUid: string): Promise<FraudReportRecord[]> {
      const snap = await db
        .collection("fraudReports")
        .where("reporterUid", "==", reporterUid)
        .limit(100)
        .get();
      return snap.docs
        .map((d) => d.data() as FraudReportRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async updateFraudReport(reportId: string, updates: Partial<FraudReportRecord>): Promise<void> {
      await db.collection("fraudReports").doc(reportId).update(updates);
    },

    async createEvidenceBundle(bundle: EvidenceBundleRecord): Promise<void> {
      await db.collection("evidenceBundles").doc(bundle.bundleId).create(bundle);
    },

    async getEvidenceBundleById(bundleId: string): Promise<EvidenceBundleRecord | null> {
      const doc = await db.collection("evidenceBundles").doc(bundleId).get();
      return doc.exists ? (doc.data() as EvidenceBundleRecord) : null;
    },

    async listEvidenceBundles(limit = 100): Promise<EvidenceBundleRecord[]> {
      const snap = await db.collection("evidenceBundles").limit(limit).get();
      return snap.docs
        .map((d) => d.data() as EvidenceBundleRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async updateEvidenceBundle(
      bundleId: string,
      updates: Partial<EvidenceBundleRecord>,
    ): Promise<void> {
      await db.runTransaction(async (tx) => {
        const ref = db.collection("evidenceBundles").doc(bundleId);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new NotFoundError("NOT_FOUND", "Evidence bundle not found.");
        }
        const existing = snap.data() as EvidenceBundleRecord;
        if (existing.locked) {
          throw new ConflictError(
            "EVIDENCE_BUNDLE_LOCKED",
            "Locked evidence bundles are immutable and cannot be modified.",
          );
        }
        tx.update(ref, updates);
      });
    },

    async lockEvidenceBundle(params: {
      bundleId: string;
      manifestSha256: string;
      lockedByUid: string;
      lockedAt: string;
    }): Promise<EvidenceBundleRecord> {
      return db.runTransaction(async (tx) => {
        const ref = db.collection("evidenceBundles").doc(params.bundleId);
        const snap = await tx.get(ref);
        if (!snap.exists) {
          throw new NotFoundError("NOT_FOUND", "Evidence bundle not found.");
        }
        const existing = snap.data() as EvidenceBundleRecord;
        if (existing.locked) {
          throw new ConflictError("EVIDENCE_BUNDLE_LOCKED", "Evidence bundle is already locked.");
        }
        const updated: EvidenceBundleRecord = {
          ...existing,
          manifestSha256: params.manifestSha256,
          locked: true,
          lockedAt: params.lockedAt,
          lockedByUid: params.lockedByUid,
        };
        tx.set(ref, updated);
        return updated;
      });
    },

    async createBlacklistRecord(record: BlacklistRecord): Promise<void> {
      await db.collection("blacklistRecords").doc(record.id).create(record);
    },

    async getBlacklistRecordById(recordId: string): Promise<BlacklistRecord | null> {
      const doc = await db.collection("blacklistRecords").doc(recordId).get();
      return doc.exists ? (doc.data() as BlacklistRecord) : null;
    },

    async listBlacklistRecordsByCandidate(candidateUid: string): Promise<BlacklistRecord[]> {
      const snap = await db
        .collection("blacklistRecords")
        .where("candidateUid", "==", candidateUid)
        .limit(50)
        .get();
      return snap.docs.map((d) => d.data() as BlacklistRecord);
    },

    async listBlacklistRecords(limit = 100): Promise<BlacklistRecord[]> {
      const snap = await db.collection("blacklistRecords").limit(limit).get();
      return snap.docs
        .map((d) => d.data() as BlacklistRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async updateBlacklistRecord(
      recordId: string,
      updates: Partial<BlacklistRecord>,
    ): Promise<void> {
      await db.collection("blacklistRecords").doc(recordId).update(updates);
    },

    async createAppeal(appeal: BlacklistAppealRecord): Promise<void> {
      await db.collection("blacklistAppeals").doc(appeal.id).create(appeal);
    },

    async getAppealById(appealId: string): Promise<BlacklistAppealRecord | null> {
      const doc = await db.collection("blacklistAppeals").doc(appealId).get();
      return doc.exists ? (doc.data() as BlacklistAppealRecord) : null;
    },

    async listAppealsByCandidate(candidateUid: string): Promise<BlacklistAppealRecord[]> {
      const snap = await db
        .collection("blacklistAppeals")
        .where("candidateUid", "==", candidateUid)
        .limit(50)
        .get();
      return snap.docs
        .map((d) => d.data() as BlacklistAppealRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async listAppeals(limit = 100): Promise<BlacklistAppealRecord[]> {
      const snap = await db.collection("blacklistAppeals").limit(limit).get();
      return snap.docs
        .map((d) => d.data() as BlacklistAppealRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async updateAppeal(appealId: string, updates: Partial<BlacklistAppealRecord>): Promise<void> {
      await db.collection("blacklistAppeals").doc(appealId).update(updates);
    },

    async createNotification(notification: CandidateNotification): Promise<void> {
      await db.collection("notifications").doc(notification.id).create(notification);
    },

    async listNotificationsForUser(recipientUid: string): Promise<CandidateNotification[]> {
      const snap = await db
        .collection("notifications")
        .where("recipientUid", "==", recipientUid)
        .limit(50)
        .get();
      return snap.docs
        .map((d) => d.data() as CandidateNotification)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  };

  return { auth, users, companies, storage, offers, consent, evidence };
}
