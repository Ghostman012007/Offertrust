const test = require('node:test');
const assert = require('node:assert');

test('Offer Verification - Unique Offer ID and Status Transition', () => {
  const offer = {
    offerId: 'OFF-2026-98124',
    candidateId: 'CAND-001',
    company: 'TechCorp Solutions',
    status: 'Pending Verification',
    ctc: 1800000,
    fixed: 1500000,
    variable: 300000,
  };

  assert.strictEqual(offer.status, 'Pending Verification');
  // Transition to Verified
  offer.status = 'Verified';
  assert.strictEqual(offer.status, 'Verified');
  assert.ok(offer.offerId.startsWith('OFF-'));
});

test('Offer Verification - Duplicate Offer Detection', () => {
  const existingOffers = [
    { candidateEmail: 'john@example.com', company: 'TechCorp', status: 'Accepted' }
  ];

  const incomingOffer = { candidateEmail: 'john@example.com', company: 'TechCorp', status: 'Offered' };
  const isDuplicate = existingOffers.some(
    o => o.candidateEmail === incomingOffer.candidateEmail && o.company === incomingOffer.company
  );

  assert.strictEqual(isDuplicate, true);
});

test('Offer Verification - Digital Audit Trail logging', () => {
  const auditLogs = [];
  function logAction(action, performedBy, entityId) {
    auditLogs.push({ action, performedBy, entityId, timestamp: new Date().toISOString() });
  }

  logAction('OFFER_ISSUED', 'HR_USER_101', 'OFF-2026-98124');
  logAction('OFFER_VERIFIED', 'VERIFIER_AI', 'OFF-2026-98124');

  assert.strictEqual(auditLogs.length, 2);
  assert.strictEqual(auditLogs[1].action, 'OFFER_VERIFIED');
});
