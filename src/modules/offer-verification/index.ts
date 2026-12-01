/**
 * OfferTrust - Offer Verification System
 * Document authenticity, HR/Company identity check, unique offer ID generation,
 * duplicate offer detection, verification audit trail.
 */

export interface VerificationAuditRecord {
  auditId: string;
  offerId: string;
  action: 'ISSUED' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'FLAGGED';
  performedBy: string;
  timestamp: string;
  hashSignature: string;
}

export function generateOfferIdentifier(companyCode: string, year: number = 2026): string {
  const randomSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `OT-${companyCode.toUpperCase()}-${year}-${randomSuffix}`;
}
