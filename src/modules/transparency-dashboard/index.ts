/**
 * OfferTrust - Transparency Dashboard Module
 * Verified offers by company and role, anonymized compensation benchmarks for candidates,
 * coordinator/admin dashboards without exposing PII.
 */

export interface CompensationBenchmark {
  role: string;
  industry: string;
  averageFixed: number;
  averageVariable: number;
  totalVerifiedOffers: number;
  percentile25: number;
  percentile75: number;
}
