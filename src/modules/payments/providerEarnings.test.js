const test = require('node:test');
const assert = require('node:assert/strict');
const { sumProviderSettlements } = require('./providerEarnings');

const settled = (taskId, payout, overrides = {}) => ({
  taskId, amount: payout, providerPayoutAmount: payout,
  task: { status: 'PAID', escrowStatus: 'RELEASED', paymentStatus: 'RELEASED', payments: [], disputes: [], ...overrides },
});

test('earnings use settled payout after fees and count duplicate releases once', () => {
  assert.deepEqual(sumProviderSettlements([
    settled(1, 480000), settled(1, 480000), settled(2, 90000),
  ]), { totalEarnings: 570000, settledTasks: 2, settlementMode: 'SIMULATED_DEMO' });
});

test('unfinished, disputed, refunded and reversed tasks do not contribute earnings', () => {
  assert.equal(sumProviderSettlements([
    settled(1, 480000, { status: 'PENDING_CONFIRMATION' }),
    settled(2, 480000, { disputes: [{ id: 1 }] }),
    settled(3, 480000, { payments: [{ id: 2 }] }),
    settled(4, 480000, { escrowStatus: 'REFUNDED' }),
    settled(5, 480000, { paymentStatus: 'REFUNDED' }),
  ]).totalEarnings, 0);
});
