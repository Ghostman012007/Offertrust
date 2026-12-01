const test = require('node:test');
const assert = require('node:assert');

test('Transparency Dashboard - Aggregate Compensation Without PII Leakage', () => {
  const verifiedOffers = [
    { role: 'Backend Engineer', company: 'Alpha', ctc: 1800000 },
    { role: 'Backend Engineer', company: 'Alpha', ctc: 2200000 },
    { role: 'Backend Engineer', company: 'Beta', ctc: 2000000 }
  ];

  function getAggregateMetrics(offers, targetRole) {
    const matching = offers.filter(o => o.role === targetRole);
    const avgCtc = matching.reduce((sum, o) => sum + o.ctc, 0) / matching.length;
    return {
      role: targetRole,
      count: matching.length,
      averageCtc: avgCtc,
    };
  }

  const metrics = getAggregateMetrics(verifiedOffers, 'Backend Engineer');
  assert.strictEqual(metrics.count, 3);
  assert.strictEqual(metrics.averageCtc, 2000000);
});
