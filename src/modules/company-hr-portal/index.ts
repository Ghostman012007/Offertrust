/**
 * OfferTrust - HR and Company Portal Module
 * Organization verification, official offer issuance, candidate-submitted offer verification,
 * duplicate offer checking, and authorization-gated compensation view.
 */

export interface OrganizationProfile {
  orgId: string;
  name: string;
  corporateDomain: string;
  isVerifiedOrg: boolean;
  authorizedHRList: string[];
}

export function verifyHREligibility(hrEmail: string, org: OrganizationProfile): boolean {
  const domain = hrEmail.split('@')[1];
  return org.isVerifiedOrg && domain === org.corporateDomain;
}
