const test = require('node:test');
const assert = require('node:assert');

test('Fraud Detection - Blacklist and Fake Offer Identification', () => {
  const blacklistRegistry = new Set(['fraud-hr@fakeconsulting.com', 'scam-corp.net']);

  function verifyIssuer(issuerEmail, domain) {
    if (blacklistRegistry.has(issuerEmail) || blacklistRegistry.has(domain)) {
      return { verified: false, reason: 'Issuer is flagged in global blacklist' };
    }
    return { verified: true };
  }

  const check1 = verifyIssuer('fraud-hr@fakeconsulting.com', 'fakeconsulting.com');
  assert.strictEqual(check1.verified, false);
  assert.ok(check1.reason.includes('blacklist'));

  const check2 = verifyIssuer('recruiter@google.com', 'google.com');
  assert.strictEqual(check2.verified, true);
});

test('Fraud Detection - Multi-factor Anomaly & Discrepancy Score', () => {
  function calculateAnomalyScore(offerDetails) {
    let score = 0;
    if (!offerDetails.officialDomainMatch) score += 40;
    if (!offerDetails.authorizedSignatory) score += 30;
    if (offerDetails.salaryDeviatesAboveNormalRange) score += 30;
    return score;
  }

  const suspiciousOffer = {
    officialDomainMatch: false,
    authorizedSignatory: false,
    salaryDeviatesAboveNormalRange: true,
  };

  assert.strictEqual(calculateAnomalyScore(suspiciousOffer), 100);
});
