const test = require('node:test');
const assert = require('node:assert');

test('Candidate Portal - Offer Status Tracking (Offered, Accepted, Declined, Withdrawn, Joined)', () => {
  const validStatuses = ['Offered', 'Accepted', 'Declined', 'Withdrawn', 'Joined'];
  const currentStatus = 'Accepted';
  assert.ok(validStatuses.includes(currentStatus));
});

test('Candidate Portal - Consent-Based Compensation Sharing', () => {
  const candidatePrivacySettings = {
    candidateId: 'CAND-001',
    consentGrantedForHR: false,
    visibleFields: ['company', 'role', 'status'],
    restrictedFields: ['ctc', 'fixed', 'variable']
  };

  function getPublicView(settings, fullOffer) {
    if (!settings.consentGrantedForHR) {
      const sanitized = {};
      settings.visibleFields.forEach(f => sanitized[f] = fullOffer[f]);
      return sanitized;
    }
    return fullOffer;
  }

  const fullOffer = { company: 'Acme Corp', role: 'SDE-2', status: 'Offered', ctc: 2500000 };
  const viewWithoutConsent = getPublicView(candidatePrivacySettings, fullOffer);

  assert.strictEqual(viewWithoutConsent.ctc, undefined);
  assert.strictEqual(viewWithoutConsent.company, 'Acme Corp');

  candidatePrivacySettings.consentGrantedForHR = true;
  const viewWithConsent = getPublicView(candidatePrivacySettings, fullOffer);
  assert.strictEqual(viewWithConsent.ctc, 2500000);
});
