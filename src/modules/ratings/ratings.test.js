const test = require('node:test');
const assert = require('node:assert/strict');
let records, task, aggregateValue, queue = Promise.resolve(), uniqueFailure = false;
const requester = { id: 1, role: 'REQUESTER' };
function mock(path, exports) {
  const id = require.resolve(path); require.cache[id] = { id, filename: id, loaded: true, exports };
}
const repository = {
  findTaskForRating: async id => ({ ...task, id }),
  findExistingRating: async id => records.find(r => r.taskId === id),
  lockProviderForRating: async id => assert.equal(id, 2),
  createRating: async data => {
    if (uniqueFailure) throw Object.assign(new Error('Duplicate'), { code: 'P2002' });
    const record = { id: records.length + 1, createdAt: new Date(), ...data }; records.push(record); return record;
  },
  getRatingStatsForUser: async () => ({ _avg: { rating: records.length ? records.reduce((sum, r) => sum + r.rating, 0) / records.length : null }, _count: { rating: records.length } }),
  updateUserRating: async (_id, value) => { aggregateValue = value; },
  listRatingsForUser: async () => records,
};
mock('./repository', repository);
mock('../../database/taskTransaction', { withTaskLock: (_id, action) => {
  const result = queue.then(action); queue = result.catch(() => {}); return result;
} });
mock('../reviews/repository', {});
const service = require('./service');
function reset() {
  records = []; uniqueFailure = false; aggregateValue = null;
  task = { status: 'PAID', escrowStatus: 'RELEASED', paymentStatus: 'RELEASED', createdById: 1, assignedProviderId: 2,
    payments: [{ type: 'ESCROW_RELEASE', status: 'SUCCESS', lifecycleStatus: 'RELEASED', providerId: 2 }] };
}
test('eligibility requires completion and successful settlement, not only a status', async () => {
  for (const change of [{ status: 'IN_PROGRESS' }, { status: 'COMPLETED', escrowStatus: 'HELD' }, { payments: [] },
    { paymentStatus: 'REFUNDED' }, { status: 'DISPUTED' }, { payments: [{ type: 'ESCROW_RELEASE', status: 'FAILED' }] }]) {
    reset(); Object.assign(task, change);
    assert.equal((await service.getMyTaskRatingStatus(10, requester)).canRate, false);
    await assert.rejects(service.createRating({ taskId: 10, rating: 5 }, requester), { statusCode: 400 });
  }
});
test('unassigned tasks are not eligible and both star boundaries are accepted after settlement', async () => {
  reset(); task.assignedProviderId = null;
  assert.equal((await service.getMyTaskRatingStatus(10, requester)).canRate, false);
  reset();
  for (const rating of [1, 5]) assert.equal((await service.createRating({ taskId: rating, rating }, requester)).rating, rating);
});
test('deferred rating remains eligible; submission is immutable and visible on another session', async () => {
  reset();
  assert.equal((await service.getMyTaskRatingStatus(10, requester)).canRate, true);
  assert.equal((await service.getMyTaskRatingStatus(10, { ...requester })).canRate, true);
  await service.createRating({ taskId: 10, rating: 4, comment: '  Good work  ' }, requester);
  const status = await service.getMyTaskRatingStatus(10, { ...requester });
  assert.equal(status.canRate, false); assert.equal(status.hasRated, true);
  assert.equal(status.rating.comment, 'Good work');
  await assert.rejects(service.createRating({ taskId: 10, rating: 1 }, requester), { statusCode: 409 });
  assert.equal(records[0].rating, 4);
});
test('invalid stars, self-rating and unauthorized targets are rejected', async () => {
  reset();
  for (const rating of [0, 6, 1.5, '5', null]) await assert.rejects(service.createRating({ taskId: 10, rating }, requester), { statusCode: 400 });
  await assert.rejects(service.createRating({ taskId: 10, rating: 5, comment: 'x'.repeat(501) }, requester), { statusCode: 400 });
  await assert.rejects(service.createRating({ taskId: 10, rating: 5 }, null), { statusCode: 401 });
  for (const user of [{ id: 9, role: 'REQUESTER' }, { id: 2, role: 'PROVIDER' }]) {
    await assert.rejects(service.createRating({ taskId: 10, rating: 5 }, user), { statusCode: 403 });
    await assert.rejects(service.getMyTaskRatingStatus(10, user), { statusCode: 403 });
  }
  await assert.rejects(service.createRating({ taskId: 10, rating: 5, toUserId: 9 }, requester), { statusCode: 400 });
  task.assignedProviderId = 1;
  await assert.rejects(service.createRating({ taskId: 10, rating: 5 }, requester), { statusCode: 400 });
});
test('concurrent duplicates create one review; aggregates include persisted reviews only', async () => {
  reset();
  const results = await Promise.allSettled([1, 2].map(() => service.createRating({ taskId: 10, rating: 5 }, requester)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.statusCode, 409);
  await service.createRating({ taskId: 11, rating: 3 }, requester);
  assert.equal(records.length, 2); assert.equal(aggregateValue, 4);
  aggregateValue = 'unchanged';
  const result = await service.getUserRatings(2);
  assert.equal(result.averageRating, 4); assert.equal(result.totalReviews, 2); assert.equal(aggregateValue, 'unchanged');
});
test('database unique conflicts return 409 and legacy reviews cannot bypass eligibility', async () => {
  reset(); uniqueFailure = true;
  await assert.rejects(service.createRating({ taskId: 10, rating: 5 }, requester), { statusCode: 409 });
  await assert.rejects(require('../reviews/service').createReview({}), { statusCode: 410 });
});
