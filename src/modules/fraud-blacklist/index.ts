/**
 * OfferTrust - Blacklist and Fraud Reporting Module
 * Reporting fake/misleading offers, multi-step investigation, appeals, blacklist enforcement.
 */

export interface FraudReport {
  reportId: string;
  reportedEntity: string;
  entityType: 'CANDIDATE' | 'HR' | 'COMPANY';
  evidenceUrls: string[];
  status: 'PENDING_INVESTIGATION' | 'UPHELD_BLACKLISTED' | 'DISMISSED';
  reason: string;
  appealHistory?: Array<{ date: string; explanation: string; decision: string }>;
}
