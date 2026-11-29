import { randomUUID } from "node:crypto";
import type {
  AuthAdminGateway,
  AuthRecordSummary,
  CompanyStoreGateway,
  ConsentStoreGateway,
  DecodedAuthToken,
  EvidenceStoreGateway,
  ExtractionCacheEntry,
  OfferStoreGateway,
  SecurityAuditEvent,
  ServerGateways,
  StorageGateway,
  UserStoreGateway,
} from "@/lib/adapters/firebase-admin";
import type { DnsResolverGateway } from "@/lib/adapters/dns";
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
import type { CompanyGroundTruthOffer, OfferRecord } from "@/types/offer";
import type { UserProfile } from "@/types/user";

export interface MockTokenDescriptor {
  uid: string;
  email: string;
  emailVerified: boolean;
  expired?: boolean;
  revoked?: boolean;
}

export class InMemoryDnsResolver implements DnsResolverGateway {
  public readonly txtRecords = new Map<string, string[]>();

  public setTxtRecords(domain: string, records: string[]): void {
    this.txtRecords.set(domain.toLowerCase(), [...records]);
  }

  public async resolveTxtRecords(domain: string): Promise<string[]> {
    return [...(this.txtRecords.get(domain.toLowerCase()) ?? [])];
  }
}

export class InMemoryServerGateways implements ServerGateways {
  public readonly authUsers = new Map<string, AuthRecordSummary>();
  public readonly profiles = new Map<string, UserProfile>();
  public readonly idTokens = new Map<string, MockTokenDescriptor>();
  public readonly sessionCookies = new Map<string, MockTokenDescriptor>();
  public readonly customClaims = new Map<string, Record<string, unknown>>();
  public readonly companyRecords = new Map<string, CompanyRecord>();
  public readonly invitationRecords = new Map<string, HrInvitationRecord>();
  public readonly privateFiles = new Map<string, { bytes: Buffer; contentType: string }>();
  public readonly offerRecords = new Map<string, OfferRecord>();
  public readonly groundTruthOffers = new Map<string, CompanyGroundTruthOffer>();
  public readonly extractionCache = new Map<string, ExtractionCacheEntry>();
  public readonly consentRequests = new Map<string, ConsentRequestRecord>();
  public readonly consentAccessLogs: ConsentAccessLog[] = [];
  public readonly fraudReports = new Map<string, FraudReportRecord>();
  public readonly evidenceBundles = new Map<string, EvidenceBundleRecord>();
  public readonly blacklistRecords = new Map<string, BlacklistRecord>();
  public readonly blacklistAppeals = new Map<string, BlacklistAppealRecord>();
  public readonly notifications = new Map<string, CandidateNotification>();
  public readonly auditEvents: SecurityAuditEvent[] = [];
  public readonly revokedUids = new Set<string>();
  public failNextConsentAuditWrite = false;
  public onBeforeConsumeConsent: (() => void | Promise<void>) | null = null;

  public seedAuthUser(user: AuthRecordSummary): void {
    this.authUsers.set(user.uid, { ...user });
  }

  public issueMockIdToken(token: string, descriptor: MockTokenDescriptor): void {
    this.idTokens.set(token, { ...descriptor });
  }

  public issueMockSessionCookie(cookie: string, descriptor: MockTokenDescriptor): void {
    this.sessionCookies.set(cookie, { ...descriptor });
  }

  public seedVerifiedUserWithSession(
    profile: UserProfile,
    cookieName = "session_for_" + profile.uid,
  ): string {
    this.seedAuthUser({
      uid: profile.uid,
      email: profile.email,
      emailVerified: profile.emailVerified,
      disabled: profile.status === "SUSPENDED",
    });
    this.profiles.set(profile.uid, { ...profile });
    this.issueMockSessionCookie(cookieName, {
      uid: profile.uid,
      email: profile.email,
      emailVerified: profile.emailVerified,
    });
    return cookieName;
  }

  public readonly auth: AuthAdminGateway = {
    verifyIdToken: async (idToken: string, checkRevoked = true): Promise<DecodedAuthToken> => {
      const entry = this.idTokens.get(idToken);
      if (!entry) {
        throw new UnauthorizedError("INVALID_TOKEN", "Invalid Firebase ID token.");
      }
      if (entry.expired || (checkRevoked && (entry.revoked || this.revokedUids.has(entry.uid)))) {
        throw new UnauthorizedError("SESSION_EXPIRED", "Your session has expired.");
      }
      const authUser = this.authUsers.get(entry.uid);
      if (authUser?.disabled) {
        throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
      }
      return {
        uid: entry.uid,
        email: entry.email,
        emailVerified: entry.emailVerified,
      };
    },

    verifySessionCookie: async (
      sessionCookie: string,
      checkRevoked = true,
    ): Promise<DecodedAuthToken> => {
      const entry = this.sessionCookies.get(sessionCookie);
      if (!entry) {
        throw new UnauthorizedError("INVALID_TOKEN", "Invalid session cookie.");
      }
      if (entry.expired || (checkRevoked && (entry.revoked || this.revokedUids.has(entry.uid)))) {
        throw new UnauthorizedError("SESSION_EXPIRED", "Your session has expired.");
      }
      const authUser = this.authUsers.get(entry.uid);
      if (authUser?.disabled) {
        throw new ForbiddenError("ACCOUNT_SUSPENDED", "This account has been suspended.");
      }
      return {
        uid: entry.uid,
        email: entry.email,
        emailVerified: entry.emailVerified,
      };
    },

    createSessionCookie: async (idToken: string, _expiresInMs: number): Promise<string> => {
      const entry = this.idTokens.get(idToken);
      if (!entry) {
        throw new UnauthorizedError("INVALID_TOKEN", "Invalid ID token.");
      }
      const cookieVal = `session_${entry.uid}_${this.sessionCookies.size + 1}`;
      this.sessionCookies.set(cookieVal, { ...entry });
      return cookieVal;
    },

    revokeRefreshTokens: async (uid: string): Promise<void> => {
      this.revokedUids.add(uid);
    },

    setCustomUserClaims: async (uid: string, claims: Record<string, unknown>): Promise<void> => {
      this.customClaims.set(uid, { ...claims });
    },

    getAuthUser: async (uid: string): Promise<AuthRecordSummary> => {
      const user = this.authUsers.get(uid);
      if (!user) {
        throw new UnauthorizedError("INVALID_TOKEN", "Firebase user does not exist.");
      }
      return { ...user };
    },

    setAuthUserDisabled: async (uid: string, disabled: boolean): Promise<void> => {
      const existing = this.authUsers.get(uid);
      if (existing) {
        this.authUsers.set(uid, { ...existing, disabled });
      }
    },
  };

  public readonly users: UserStoreGateway = {
    getUserProfile: async (uid: string): Promise<UserProfile | null> => {
      const profile = this.profiles.get(uid);
      return profile ? { ...profile } : null;
    },

    getUserByEmail: async (email: string): Promise<UserProfile | null> => {
      const target = email.trim().toLowerCase();
      for (const profile of this.profiles.values()) {
        if (profile.email.toLowerCase() === target) {
          return { ...profile };
        }
      }
      return null;
    },

    listUsersByCompany: async (companyId: string): Promise<UserProfile[]> => {
      return [...this.profiles.values()]
        .filter((u) => u.companyId === companyId)
        .map((u) => ({ ...u }));
    },

    listUsers: async (limit = 50): Promise<UserProfile[]> => {
      return [...this.profiles.values()].slice(0, limit).map((u) => ({ ...u }));
    },

    createUserProfile: async (profile: UserProfile): Promise<void> => {
      if (this.profiles.has(profile.uid)) {
        const err = new Error("Already exists") as Error & { code: string };
        err.code = "ALREADY_EXISTS";
        throw err;
      }
      this.profiles.set(profile.uid, { ...profile });
    },

    updateUserProfile: async (uid: string, updates: Partial<UserProfile>): Promise<void> => {
      const existing = this.profiles.get(uid);
      if (!existing) {
        throw new Error("Profile not found");
      }
      this.profiles.set(uid, { ...existing, ...updates });
    },

    recordSecurityAuditEvent: async (event: SecurityAuditEvent): Promise<void> => {
      this.auditEvents.push({ ...event });
    },
  };

  public readonly companies: CompanyStoreGateway = {
    createCompany: async (company: CompanyRecord): Promise<void> => {
      if (this.companyRecords.has(company.id)) {
        throw new Error("Company already exists");
      }
      this.companyRecords.set(company.id, { ...company });
    },

    getCompanyById: async (companyId: string): Promise<CompanyRecord | null> => {
      const company = this.companyRecords.get(companyId);
      return company ? { ...company } : null;
    },

    getCompanyByDomain: async (officialDomain: string): Promise<CompanyRecord | null> => {
      const norm = officialDomain.trim().toLowerCase();
      for (const company of this.companyRecords.values()) {
        if (company.officialDomain === norm) {
          return { ...company };
        }
      }
      return null;
    },

    listCompanies: async (status?: CompanyStatus): Promise<CompanyRecord[]> => {
      const all = [...this.companyRecords.values()];
      return (status ? all.filter((c) => c.status === status) : all).map((c) => ({ ...c }));
    },

    updateCompany: async (companyId: string, updates: Partial<CompanyRecord>): Promise<void> => {
      const existing = this.companyRecords.get(companyId);
      if (!existing) {
        throw new Error("Company not found");
      }
      this.companyRecords.set(companyId, { ...existing, ...updates });
    },

    createInvitation: async (invite: HrInvitationRecord): Promise<void> => {
      this.invitationRecords.set(invite.id, { ...invite });
    },

    getInvitationById: async (inviteId: string): Promise<HrInvitationRecord | null> => {
      const invite = this.invitationRecords.get(inviteId);
      return invite ? { ...invite } : null;
    },

    getInvitationByTokenHash: async (tokenHash: string): Promise<HrInvitationRecord | null> => {
      for (const invite of this.invitationRecords.values()) {
        if (invite.tokenHash === tokenHash) {
          return { ...invite };
        }
      }
      return null;
    },

    listInvitationsByCompany: async (companyId: string): Promise<HrInvitationRecord[]> => {
      return [...this.invitationRecords.values()]
        .filter((i) => i.companyId === companyId)
        .map((i) => ({ ...i }));
    },

    updateInvitation: async (
      inviteId: string,
      updates: Partial<HrInvitationRecord>,
    ): Promise<void> => {
      const existing = this.invitationRecords.get(inviteId);
      if (!existing) {
        throw new Error("Invitation not found");
      }
      this.invitationRecords.set(inviteId, { ...existing, ...updates });
    },
  };

  public readonly storage: StorageGateway = {
    uploadPrivateFile: async (
      storagePath: string,
      bytes: Buffer,
      contentType: string,
    ): Promise<void> => {
      this.privateFiles.set(storagePath, { bytes: Buffer.from(bytes), contentType });
    },

    downloadPrivateFile: async (storagePath: string): Promise<Buffer> => {
      const file = this.privateFiles.get(storagePath);
      if (!file) {
        throw new Error(`Private file not found: ${storagePath}`);
      }
      return Buffer.from(file.bytes);
    },
  };

  public readonly offers: OfferStoreGateway = {
    createOffer: async (offer: OfferRecord): Promise<void> => {
      this.offerRecords.set(offer.id, structuredClone(offer));
    },

    getOfferById: async (offerId: string): Promise<OfferRecord | null> => {
      const offer = this.offerRecords.get(offerId);
      return offer ? structuredClone(offer) : null;
    },

    listOffersByOwner: async (ownerUid: string, limit = 25, offset = 0): Promise<OfferRecord[]> => {
      return [...this.offerRecords.values()]
        .filter((o) => o.ownerUid === ownerUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(offset, offset + limit)
        .map((o) => structuredClone(o));
    },

    findOffersBySha256: async (sha256: string): Promise<OfferRecord[]> => {
      return [...this.offerRecords.values()]
        .filter((o) => o.sha256 === sha256)
        .map((o) => structuredClone(o));
    },

    findOffersByNormalizedTextHash: async (normalizedTextHash: string): Promise<OfferRecord[]> => {
      return [...this.offerRecords.values()]
        .filter((o) => o.normalizedTextHash === normalizedTextHash)
        .map((o) => structuredClone(o));
    },

    listRecentOffers: async (limit = 50): Promise<OfferRecord[]> => {
      return [...this.offerRecords.values()].slice(0, limit).map((o) => structuredClone(o));
    },

    createCompanyGroundTruthOffer: async (record: CompanyGroundTruthOffer): Promise<void> => {
      this.groundTruthOffers.set(record.id, structuredClone(record));
    },

    listCompanyGroundTruthOffers: async (companyId: string): Promise<CompanyGroundTruthOffer[]> => {
      return [...this.groundTruthOffers.values()]
        .filter((r) => r.companyId === companyId)
        .map((r) => structuredClone(r));
    },

    findCompanyGroundTruthMatch: async (params: {
      offerCode: string;
      candidateEmailHash: string;
    }): Promise<CompanyGroundTruthOffer | null> => {
      for (const record of this.groundTruthOffers.values()) {
        if (
          record.offerCode === params.offerCode.trim() &&
          record.candidateEmailHash === params.candidateEmailHash
        ) {
          return structuredClone(record);
        }
      }
      return null;
    },

    getCachedExtraction: async (cacheKey: string): Promise<ExtractionCacheEntry | null> => {
      const entry = this.extractionCache.get(cacheKey);
      if (!entry || new Date(entry.expiresAt).getTime() <= Date.now()) {
        return null;
      }
      return structuredClone(entry);
    },

    setCachedExtraction: async (entry: ExtractionCacheEntry): Promise<void> => {
      this.extractionCache.set(entry.cacheKey, structuredClone(entry));
    },
  };

  public readonly consent: ConsentStoreGateway = {
    createConsentRequest: async (record: ConsentRequestRecord): Promise<void> => {
      this.consentRequests.set(record.id, structuredClone(record));
    },

    getConsentRequestById: async (requestId: string): Promise<ConsentRequestRecord | null> => {
      const rec = this.consentRequests.get(requestId);
      return rec ? structuredClone(rec) : null;
    },

    listConsentRequestsForCandidate: async (
      candidateUid: string,
    ): Promise<ConsentRequestRecord[]> => {
      return [...this.consentRequests.values()]
        .filter((r) => r.candidateUid === candidateUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => structuredClone(r));
    },

    listConsentRequestsForCompany: async (companyId: string): Promise<ConsentRequestRecord[]> => {
      return [...this.consentRequests.values()]
        .filter((r) => r.companyId === companyId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => structuredClone(r));
    },

    findDuplicateConsentRequest: async (params: {
      offerId: string;
      requesterUid: string;
      companyId: string;
    }): Promise<ConsentRequestRecord | null> => {
      const nowMs = Date.now();
      for (const rec of this.consentRequests.values()) {
        if (
          rec.offerId === params.offerId &&
          rec.requesterUid === params.requesterUid &&
          rec.companyId === params.companyId
        ) {
          const activeStatus =
            rec.status === "PENDING" || rec.status === "APPROVED" || rec.status === "PARTIAL";
          const notExpired = new Date(rec.expiresAt).getTime() > nowMs;
          if (activeStatus && !rec.revokedAt && notExpired) {
            return structuredClone(rec);
          }
        }
      }
      return null;
    },

    updateConsentRequest: async (
      requestId: string,
      updates: Partial<ConsentRequestRecord>,
    ): Promise<void> => {
      const existing = this.consentRequests.get(requestId);
      if (!existing) {
        throw new Error("Consent request not found");
      }
      this.consentRequests.set(requestId, { ...existing, ...updates });
    },

    verifyActiveConsentAndRecordAudit: async (params: {
      requestId: string;
      offerId: string;
      requesterUid: string;
      companyId: string;
      requestedReadFields: ConsentField[] | null;
      accessPurpose: string;
    }): Promise<{ grant: ConsentRequestRecord; fieldsViewed: ConsentField[] }> => {
      if (this.onBeforeConsumeConsent) {
        await this.onBeforeConsumeConsent();
      }
      const grant = this.consentRequests.get(params.requestId);
      if (!grant) {
        throw new ForbiddenError("FORBIDDEN", "Consent request not found.");
      }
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
        this.consentRequests.set(grant.id, { ...grant, status: "EXPIRED", updatedAt: now });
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

      if (this.failNextConsentAuditWrite) {
        this.failNextConsentAuditWrite = false;
        throw new Error("Simulated Firestore audit write failure");
      }

      const log: ConsentAccessLog = {
        id: `cal_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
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
        fieldsViewed: [...fieldsViewed],
        accessPurpose: params.accessPurpose,
        outcome: "SUCCESS",
        expiresAt: grant.expiresAt,
        revokedAt: grant.revokedAt,
        timestamp: now,
      };
      this.consentAccessLogs.push(log);
      return { grant: structuredClone(grant), fieldsViewed: [...fieldsViewed] };
    },

    recordConsentAccessAudit: async (log: ConsentAccessLog): Promise<void> => {
      if (this.failNextConsentAuditWrite) {
        this.failNextConsentAuditWrite = false;
        throw new Error("Simulated Firestore audit write failure");
      }
      this.consentAccessLogs.push(structuredClone(log));
    },

    listConsentAccessLogsForCandidate: async (
      candidateUid: string,
    ): Promise<ConsentAccessLog[]> => {
      return this.consentAccessLogs
        .filter((l) => l.candidateUid === candidateUid)
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .map((l) => structuredClone(l));
    },
  };

  public readonly evidence: EvidenceStoreGateway = {
    createFraudReport: async (report: FraudReportRecord): Promise<void> => {
      this.fraudReports.set(report.id, structuredClone(report));
    },

    getFraudReportById: async (reportId: string): Promise<FraudReportRecord | null> => {
      const r = this.fraudReports.get(reportId);
      return r ? structuredClone(r) : null;
    },

    listFraudReports: async (limit = 100): Promise<FraudReportRecord[]> => {
      return [...this.fraudReports.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },

    listFraudReportsByReporter: async (reporterUid: string): Promise<FraudReportRecord[]> => {
      return [...this.fraudReports.values()]
        .filter((r) => r.reporterUid === reporterUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => structuredClone(r));
    },

    updateFraudReport: async (
      reportId: string,
      updates: Partial<FraudReportRecord>,
    ): Promise<void> => {
      const existing = this.fraudReports.get(reportId);
      if (!existing) {
        throw new NotFoundError("NOT_FOUND", "Fraud report not found.");
      }
      this.fraudReports.set(reportId, { ...existing, ...updates });
    },

    createEvidenceBundle: async (bundle: EvidenceBundleRecord): Promise<void> => {
      this.evidenceBundles.set(bundle.bundleId, structuredClone(bundle));
    },

    getEvidenceBundleById: async (bundleId: string): Promise<EvidenceBundleRecord | null> => {
      const b = this.evidenceBundles.get(bundleId);
      return b ? structuredClone(b) : null;
    },

    listEvidenceBundles: async (limit = 100): Promise<EvidenceBundleRecord[]> => {
      return [...this.evidenceBundles.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((b) => structuredClone(b));
    },

    updateEvidenceBundle: async (
      bundleId: string,
      updates: Partial<EvidenceBundleRecord>,
    ): Promise<void> => {
      const existing = this.evidenceBundles.get(bundleId);
      if (!existing) {
        throw new NotFoundError("NOT_FOUND", "Evidence bundle not found.");
      }
      if (existing.locked) {
        throw new ConflictError(
          "EVIDENCE_BUNDLE_LOCKED",
          "Locked evidence bundles are immutable and cannot be modified.",
        );
      }
      this.evidenceBundles.set(bundleId, { ...existing, ...updates });
    },

    lockEvidenceBundle: async (params: {
      bundleId: string;
      manifestSha256: string;
      lockedByUid: string;
      lockedAt: string;
    }): Promise<EvidenceBundleRecord> => {
      const existing = this.evidenceBundles.get(params.bundleId);
      if (!existing) {
        throw new NotFoundError("NOT_FOUND", "Evidence bundle not found.");
      }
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
      this.evidenceBundles.set(params.bundleId, structuredClone(updated));
      return structuredClone(updated);
    },

    createBlacklistRecord: async (record: BlacklistRecord): Promise<void> => {
      this.blacklistRecords.set(record.id, structuredClone(record));
    },

    getBlacklistRecordById: async (recordId: string): Promise<BlacklistRecord | null> => {
      const rec = this.blacklistRecords.get(recordId);
      return rec ? structuredClone(rec) : null;
    },

    listBlacklistRecordsByCandidate: async (candidateUid: string): Promise<BlacklistRecord[]> => {
      return [...this.blacklistRecords.values()]
        .filter((r) => r.candidateUid === candidateUid)
        .map((r) => structuredClone(r));
    },

    listBlacklistRecords: async (limit = 100): Promise<BlacklistRecord[]> => {
      return [...this.blacklistRecords.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },

    updateBlacklistRecord: async (
      recordId: string,
      updates: Partial<BlacklistRecord>,
    ): Promise<void> => {
      const existing = this.blacklistRecords.get(recordId);
      if (!existing) {
        throw new NotFoundError("NOT_FOUND", "Blacklist record not found.");
      }
      this.blacklistRecords.set(recordId, { ...existing, ...updates });
    },

    createAppeal: async (appeal: BlacklistAppealRecord): Promise<void> => {
      this.blacklistAppeals.set(appeal.id, structuredClone(appeal));
    },

    getAppealById: async (appealId: string): Promise<BlacklistAppealRecord | null> => {
      const a = this.blacklistAppeals.get(appealId);
      return a ? structuredClone(a) : null;
    },

    listAppealsByCandidate: async (candidateUid: string): Promise<BlacklistAppealRecord[]> => {
      return [...this.blacklistAppeals.values()]
        .filter((a) => a.candidateUid === candidateUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((a) => structuredClone(a));
    },

    listAppeals: async (limit = 100): Promise<BlacklistAppealRecord[]> => {
      return [...this.blacklistAppeals.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((a) => structuredClone(a));
    },

    updateAppeal: async (
      appealId: string,
      updates: Partial<BlacklistAppealRecord>,
    ): Promise<void> => {
      const existing = this.blacklistAppeals.get(appealId);
      if (!existing) {
        throw new NotFoundError("NOT_FOUND", "Appeal not found.");
      }
      this.blacklistAppeals.set(appealId, { ...existing, ...updates });
    },

    createNotification: async (notification: CandidateNotification): Promise<void> => {
      this.notifications.set(notification.id, structuredClone(notification));
    },

    listNotificationsForUser: async (recipientUid: string): Promise<CandidateNotification[]> => {
      return [...this.notifications.values()]
        .filter((n) => n.recipientUid === recipientUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((n) => structuredClone(n));
    },
  };
}

export const TEST_SERVER_ENV = {
  NODE_ENV: "test" as const,
  AUTH_SESSION_COOKIE_NAME: "offertrust_session",
  AUTH_SESSION_MAX_AGE_SECONDS: 432000,
  ALLOWED_ORIGINS: ["http://localhost:3000"],
};
