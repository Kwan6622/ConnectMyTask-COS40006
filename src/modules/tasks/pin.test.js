const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
process.env.TASK_PIN_SECRET = crypto.randomBytes(32).toString('hex');
let row, task, gps, dispute, logs, queue = Promise.resolve();
const owner = { id: 1, role: 'REQUESTER' }, provider = { id: 2, role: 'PROVIDER' };
const db = {
  task: { findUnique: async ({ where }) => where.id === task.id ? task : null },
  taskCompletionPin: {
    findUnique: async () => row,
    upsert: async ({ create, update }) => { row = row ? { ...row, ...update } : create; return row; },
    update: async ({ data }) => { row = { ...row, ...data }; return row; },
  },
  dispute: { findFirst: async () => dispute ? { id: 1 } : null },
  taskActivityLog: { create: async ({ data }) => { logs.push(data); return data; } },
};
function mock(path, exports) {
  const id = require.resolve(path); require.cache[id] = { id, filename: id, loaded: true, exports };
}
mock('../../database/taskTransaction', { prisma: db, withTaskLock: (_id, action) => {
  const result = queue.then(action); queue = result.catch(() => {}); return result;
} });
mock('../tracking/service', { requireValidVerification: async () => {
  if (!gps) throw Object.assign(new Error('GPS required'), { statusCode: 409 });
} });
let finalized = [];
mock('./service', { finalizeCompletion: async (taskId, options) => { finalized.push({ taskId, ...options }); return { success: true }; } });
const pin = require('./pin');
function reset() {
  row = null; gps = true; dispute = false; logs = []; finalized = [];
  task = { id: 1, createdById: 1, assignedProviderId: 2, siteVersion: 1, status: 'IN_PROGRESS', escrowStatus: 'HELD' };
}
test('requester-only encrypted PIN; verified during work it is used once by the 100% report, with no release here', async () => {
  reset(); const issued = await pin.issue(1, owner);
  assert.match(issued.pin, /^\d{6}$/);
  assert.notEqual(row.encryptedPin, issued.pin);
  assert.equal((await pin.status(1, provider)).pin, undefined);
  assert.equal((await pin.issue(1, owner)).pin, issued.pin);
  await pin.verify(1, issued.pin, provider);
  assert.equal((await pin.status(1, owner)).pin, undefined);
  await assert.rejects(pin.verify(1, issued.pin, provider), { statusCode: 409 });
  assert.equal(await pin.consumeIfVerified(task), true);
  assert.equal(await pin.consumeIfVerified(task), false, 'single use');
  assert.equal(finalized.length, 0, 'verifying during work does not pay out by itself');
  assert.equal(task.escrowStatus, 'HELD');
  assert.equal(task.status, 'IN_PROGRESS');
  assert.equal(logs.some(log => JSON.stringify(log).includes(issued.pin)), false);
});
test('five wrong attempts lock persistently and requester cannot rotate early', async () => {
  reset(); const issued = await pin.issue(1, owner);
  const wrong = issued.pin === '000000' ? '111111' : '000000';
  const results = await Promise.allSettled(Array.from({ length: 7 }, () => pin.verify(1, wrong, provider)));
  assert.equal(results.every(result => result.status === 'rejected'), true);
  assert.equal(row.attempts, 5);
  assert.equal((await pin.issue(1, owner)).status, 'LOCKED');
  await assert.rejects(pin.verify(1, issued.pin, provider), { statusCode: 429 });
});
test('authorization, task identity, GPS, escrow and disputes are enforced', async () => {
  reset(); const issued = await pin.issue(1, owner);
  await assert.rejects(pin.status(1, { id: 3, role: 'REQUESTER' }), { statusCode: 403 });
  await assert.rejects(pin.verify(1, issued.pin, owner), { statusCode: 403 });
  await assert.rejects(pin.issue(1, provider), { statusCode: 403 });
  await assert.rejects(pin.verify(1, issued.pin, { id: 9, role: 'PROVIDER' }), { statusCode: 403 });
  await assert.rejects(pin.verify(99, issued.pin, provider), { statusCode: 404 });
  await assert.rejects(pin.verify(1, 'bad', provider), { statusCode: 400 });
  gps = false; await assert.rejects(pin.verify(1, issued.pin, provider), { statusCode: 409 });
  gps = true; task.escrowStatus = 'PENDING_DEPOSIT';
  await assert.rejects(pin.verify(1, issued.pin, provider), { statusCode: 409 });
  task.escrowStatus = 'HELD'; dispute = true;
  await assert.rejects(pin.verify(1, issued.pin, provider), { statusCode: 409 });
});
test('expiry and assignment/site changes invalidate proof; duplicate verification succeeds once', async () => {
  reset(); const issued = await pin.issue(1, owner);
  const results = await Promise.allSettled([pin.verify(1, issued.pin, provider), pin.verify(1, issued.pin, provider)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  task.siteVersion++;
  assert.equal(await pin.consumeIfVerified(task), false);
  task.siteVersion--; task.assignedProviderId = 3;
  assert.equal(await pin.consumeIfVerified(task), false);
  task.assignedProviderId = 2; row.expiresAt = new Date(0);
  assert.equal(await pin.consumeIfVerified(task), false);
  const fresh = await pin.issue(1, owner);
  assert.equal(fresh.status, 'PENDING'); assert.equal(row.attempts, 0);
});
test('after the provider reports the job done, the right PIN confirms completion and pays out at once', async () => {
  reset(); task.status = 'PENDING_CONFIRMATION';
  const issued = await pin.issue(1, owner);
  assert.match(issued.pin, /^\d{6}$/, 'requester can still get the PIN while the task waits for confirmation');
  const wrong = issued.pin === '000000' ? '111111' : '000000';
  await assert.rejects(pin.verify(1, wrong, provider), { statusCode: 400 });
  assert.equal(finalized.length, 0, 'a wrong PIN pays nothing');
  const result = await pin.verify(1, issued.pin, provider);
  assert.equal(result.completed, true);
  assert.deepEqual(finalized.map((f) => [f.taskId, f.action, f.actorId]), [[1, 'COMPLETION_CONFIRMED_BY_PIN', 2]]);
  assert.ok(row.consumedAt, 'PIN used up');
  await assert.rejects(pin.verify(1, issued.pin, provider), { statusCode: 409 });
});
