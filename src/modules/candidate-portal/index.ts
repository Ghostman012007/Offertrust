/**
 * OfferTrust - Candidate Portal Module
 * Covers candidate registration, profile, offer letter upload, status tracking,
 * consent-based compensation disclosure, and real-time notifications.
 */

export type OfferStatus = 'Offered' | 'Accepted' | 'Declined' | 'Withdrawn' | 'Joined';

export interface CandidateOffer {
  id: string;
  candidateId: string;
  candidateEmail: string;
  companyName: string;
  role: string;
  ctc: number;
  fixedComponent: number;
  variableComponent: number;
  status: OfferStatus;
  verificationStatus: 'Verified' | 'Pending Verification' | 'Rejected' | 'Expired';
  issuedAt: string;
  consentGrantedToHR: boolean;
}

export function filterCandidateOfferForHR(offer: CandidateOffer, hasCandidateConsent: boolean) {
  if (!hasCandidateConsent) {
    return {
      companyName: offer.companyName,
      role: offer.role,
      status: offer.status,
      verificationStatus: offer.verificationStatus,
      ctc: 'Confidential (Requires Candidate Consent)',
    };
  }
  return offer;
}
