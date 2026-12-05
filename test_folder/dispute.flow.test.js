// Dispute settlement: admin decides if a complaint holds, how serious it was (-> share of
// the price paid as compensation), and who gets an account warning.
// Run: node --test test_folder/dispute.flow.test.js
const assert = require('node:assert/strict');
const { test, before, after, describe } = require('node:test');
const { startPlatform } = require('./support/platformHarness');

let p;
let admin;
before(async () => { p = await startPlatform(); admin = p.createAdmin(); });
after(async () => { await p.close(); });

const pair = async () => ({ requester: await p.signup('CLIENT'), provider: await p.signup('PROVIDER') });
const user = (id) => p.store.users.find((u) => u.id === id);
const payments = (taskId, type) => p.store.payments.filter((x) => x.taskId === taskId && x.type === type);

// Bid 600,000 VND; default platform fee 20% -> provider payout 480,000, fee 120,000.
async function disputed(stage, opener, reason = 'QUALITY_ISSUE') {
  const parties = await pair();
  const { task } = await p.advanceTask(stage, parties);
  const res = await p.api('POST', `/api/tasks/${task.id}/disputes`, {
    token: parties[opener].token, body: { reason, description: 'Something went wrong with this job.' },
  });
  assert.equal(res.status, 201);
  return { ...parties, task, dispute: res.body.dispute };
}
const settle = (ctx, body, token = admin.token) => p.api('PATCH', `/api/tasks/${ctx.task.id}/disputes/${ctx.dispute.id}/review`, {
  token, body: { action: 'SETTLE', resolution: 'Checked photos and messages from both sides.', ...body },
});

describe('D1 Requester complains and the complaint is valid', () => {
  test('D1.1 MODERATE: requester refunded 50%, provider paid 50%, provider warned', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    const res = await settle(ctx, { finding: 'VALID', severity: 'MODERATE' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.settlement.compensationPercent, 50);
    assert.equal(res.body.settlement.providerPercent, 50);

    const row = p.dbTask(ctx.task.id);
    assert.equal(row.status, 'PAID');
    assert.equal(row.escrowStatus, 'RELEASED');
    assert.equal(payments(ctx.task.id, 'ESCROW_RELEASE')[0].providerPayoutAmount, 240000);
    assert.equal(payments(ctx.task.id, 'ESCROW_RELEASE')[0].platformFeeAmount, 60000);
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND')[0].amount, 300000);
    assert.equal(p.store.stripeRefunds.at(-1).amount, 300000, 'partial Stripe refund');

    assert.equal(user(ctx.provider.id).warningCount, 1);
    assert.equal(user(ctx.requester.id).warningCount || 0, 0);
    const d = p.store.disputes?.find?.((x) => x.id === ctx.dispute.id);
    if (d) assert.equal(d.status, 'RESOLVED');
  });

  test('D1.2 CRITICAL: full refund, task cancelled, provider warned', async () => {
    const ctx = await disputed('VERIFIED', 'requester', 'PROVIDER_NOT_DELIVERING');
    const res = await settle(ctx, { finding: 'VALID', severity: 'CRITICAL' });
    assert.equal(res.status, 200);
    const row = p.dbTask(ctx.task.id);
    assert.equal(row.status, 'CANCELLED');
    assert.equal(row.escrowStatus, 'REFUNDED');
    assert.equal(payments(ctx.task.id, 'ESCROW_RELEASE').length, 0);
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND')[0].amount, 600000);
    assert.equal(user(ctx.provider.id).warningCount, 1);
  });

  test('D1.3 MINOR: 25% refund and no warning by default', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    const res = await settle(ctx, { finding: 'VALID', severity: 'MINOR' });
    assert.equal(res.status, 200);
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND')[0].amount, 150000);
    assert.equal(payments(ctx.task.id, 'ESCROW_RELEASE')[0].providerPayoutAmount, 360000);
    assert.equal(user(ctx.provider.id).warningCount || 0, 0);
  });

  test('D1.4 admin can override the percentage and skip the warning', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    const res = await settle(ctx, { finding: 'VALID', severity: 'SERIOUS', compensationPercent: 40, warnAtFault: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.settlement.providerPercent, 60);
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND')[0].amount, 240000);
    assert.equal(user(ctx.provider.id).warningCount || 0, 0);
  });
});

describe('D2 Provider complains and the complaint is valid', () => {
  test('D2.1 requester never confirms finished work: provider paid 100%, requester warned', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'provider', 'REQUESTER_NOT_CONFIRMING');
    const res = await settle(ctx, { finding: 'VALID', severity: 'CRITICAL' });
    assert.equal(res.status, 200);
    assert.equal(res.body.settlement.providerPercent, 100);
    const row = p.dbTask(ctx.task.id);
    assert.equal(row.status, 'PAID');
    assert.equal(payments(ctx.task.id, 'ESCROW_RELEASE')[0].providerPayoutAmount, 480000);
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND').length, 0);
    assert.equal(user(ctx.requester.id).warningCount, 1);
    assert.equal(user(ctx.provider.id).warningCount || 0, 0);
  });

  test('D2.2 SERIOUS: provider paid 75% of the price, requester refunded the rest', async () => {
    const ctx = await disputed('VERIFIED', 'provider', 'PAYMENT_ISSUE');
    const res = await settle(ctx, { finding: 'VALID', severity: 'SERIOUS' });
    assert.equal(res.status, 200);
    assert.equal(payments(ctx.task.id, 'ESCROW_RELEASE')[0].providerPayoutAmount, 360000);
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND')[0].amount, 150000);
  });
});

describe('D3 False complaints', () => {
  test('D3.1 false requester complaint: task waits for confirmation again, requester warned, no money moves', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    const res = await settle(ctx, { finding: 'INVALID' });
    assert.equal(res.status, 200);
    const row = p.dbTask(ctx.task.id);
    assert.equal(row.status, 'PENDING_CONFIRMATION');
    assert.equal(row.escrowStatus, 'HELD');
    assert.equal(payments(ctx.task.id, 'ESCROW_REFUND').length + payments(ctx.task.id, 'ESCROW_RELEASE').length, 0);
    assert.equal(user(ctx.requester.id).warningCount, 1);
    assert.equal(res.body.dispute.status, 'REJECTED');
  });

  test('D3.2 false provider complaint: provider warned, task resumes', async () => {
    const ctx = await disputed('VERIFIED', 'provider', 'PAYMENT_ISSUE');
    const res = await settle(ctx, { finding: 'INVALID' });
    assert.equal(res.status, 200);
    assert.equal(user(ctx.provider.id).warningCount, 1);
    assert.equal(user(ctx.requester.id).warningCount || 0, 0);
    assert.ok(['ASSIGNED', 'IN_PROGRESS'].includes(p.dbTask(ctx.task.id).status));
    assert.equal(p.dbTask(ctx.task.id).escrowStatus, 'HELD');
  });

  test('D3.3 the decision is logged with finding, severity and who was warned', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    await settle(ctx, { finding: 'VALID', severity: 'MODERATE' });
    const log = p.store.activities.find((a) => a.taskId === ctx.task.id && a.action === 'DISPUTE_SETTLED');
    assert.equal(log.metadata.finding, 'VALID');
    assert.equal(log.metadata.severity, 'MODERATE');
    assert.equal(log.metadata.warnedRole, 'PROVIDER');
    assert.equal(log.metadata.split.refundAmount, 300000);
  });
});

describe('D4 Guards', () => {
  test('D4.1 only an admin can settle', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    assert.equal((await settle(ctx, { finding: 'VALID', severity: 'MINOR' }, ctx.requester.token)).status, 403);
  });

  test('D4.2 a valid finding needs a severity and every settlement needs a reason', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    assert.equal((await settle(ctx, { finding: 'VALID' })).status, 400);
    assert.equal((await settle(ctx, { finding: 'INVALID', resolution: '' })).status, 400);
    assert.equal((await settle(ctx, { finding: 'VALID', severity: 'MINOR', compensationPercent: 120 })).status, 400);
  });

  test('D4.3 a dispute cannot be settled twice', async () => {
    const ctx = await disputed('PENDING_CONFIRMATION', 'requester');
    assert.equal((await settle(ctx, { finding: 'VALID', severity: 'MINOR' })).status, 200);
    assert.equal((await settle(ctx, { finding: 'VALID', severity: 'MINOR' })).status, 409);
  });

  test('D4.4 a valid complaint before any deposit just cancels the job', async () => {
    const ctx = await disputed('ASSIGNED', 'requester', 'PROVIDER_NOT_DELIVERING');
    const res = await settle(ctx, { finding: 'VALID', severity: 'SERIOUS' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(p.dbTask(ctx.task.id).status, 'CANCELLED');
    assert.equal(user(ctx.provider.id).warningCount, 1);
  });
});
