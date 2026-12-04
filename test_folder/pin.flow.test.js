// Completion PIN workflow: the requester reads the PIN to the provider at handover,
// the right PIN confirms the job and releases the payment; with no PIN, confirmation
// or dispute within 24 hours of the provider reporting the job done, the payment is
// released automatically. Runs the real Express app against an in-memory store.
// Run: node --test test_folder/pin.flow.test.js
const assert = require('node:assert/strict');
const { test, before, after, describe } = require('node:test');
const { startPlatform } = require('./support/platformHarness');

let p;
before(async () => { p = await startPlatform(); });
after(async () => { await p.close(); });

const pair = async () => ({ requester: await p.signup('CLIENT'), provider: await p.signup('PROVIDER') });
const progress = (task, provider, body) => p.api('POST', `/api/tasks/${task.id}/progress`, { token: provider.token, body });
const pinUrl = (task, suffix = '') => `/api/tasks/${task.id}/completion-pin${suffix}`;

/** Funded, GPS-verified task with work started (IN_PROGRESS): the point where a PIN can be issued. */
async function workStarted() {
  const { requester, provider } = await pair();
  const { task } = await p.advanceTask('VERIFIED', { requester, provider });
  assert.equal((await progress(task, provider, { progressPercent: 50, note: 'Started' })).status, 201);
  return { requester, provider, task };
}

describe('F1 Completion PIN: on-site confirmation and 24-hour auto payout', () => {
  test('F1.1 only the requester can issue and read the PIN; the provider never sees it', async () => {
    const { requester, provider, task } = await workStarted();
    assert.equal((await p.api('POST', pinUrl(task), { token: provider.token })).status, 403, 'provider cannot issue');

    const issued = await p.api('POST', pinUrl(task), { token: requester.token });
    assert.equal(issued.status, 200);
    assert.match(issued.body.pin, /^\d{6}$/);
    assert.equal(issued.body.status, 'PENDING');

    const seenByProvider = await p.api('GET', pinUrl(task), { token: provider.token });
    assert.equal(seenByProvider.status, 200);
    assert.equal(seenByProvider.body.pin, undefined, 'PIN is never sent to the provider');

    const again = await p.api('POST', pinUrl(task), { token: requester.token });
    assert.equal(again.body.pin, issued.body.pin, 'asking again shows the same PIN, it is not rotated');

    assert.equal((await p.api('POST', pinUrl(task, '/verify'), { token: requester.token, body: { pin: issued.body.pin } })).status, 403,
      'requester cannot verify their own PIN');
  });

  test('F1.2 no PIN before work starts; reporting done without a PIN waits, then the PIN pays out at once', async () => {
    const { requester, provider } = await pair();
    const { task } = await p.advanceTask('VERIFIED', { requester, provider });
    assert.equal((await p.api('POST', pinUrl(task), { token: requester.token })).status, 409, 'not IN_PROGRESS yet');

    await progress(task, provider, { progressPercent: 50, note: 'Started' });
    const done = await progress(task, provider, { progressPercent: 100, note: 'Done', markAsCompleted: true });
    assert.equal(done.status, 201, 'the provider can report the job done without a PIN');
    assert.equal(p.dbTask(task.id).status, 'PENDING_CONFIRMATION');
    assert.equal(p.dbTask(task.id).escrowStatus, 'HELD');
    const notice = p.store.notifications.filter((n) => n.recipientId === requester.id && n.taskId === task.id).at(-1);
    assert.match(notice.message, /completion PIN.*24 hours/);

    const { pin } = (await p.api('POST', pinUrl(task), { token: requester.token })).body;
    const verified = await p.api('POST', pinUrl(task, '/verify'), { token: provider.token, body: { pin } });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.completed, true);
    assert.equal(p.dbTask(task.id).status, 'PAID', 'the right PIN confirms and pays without a separate Confirm click');
    assert.equal(p.dbTask(task.id).escrowStatus, 'RELEASED');
  });

  test('F1.3 wrong PINs count down and lock after 5 tries; the right PIN is refused once locked', async () => {
    const { requester, provider, task } = await workStarted();
    const { pin } = (await p.api('POST', pinUrl(task), { token: requester.token })).body;
    const wrong = pin === '000000' ? '111111' : '000000';
    const verify = (value) => p.api('POST', pinUrl(task, '/verify'), { token: provider.token, body: { pin: value } });

    const malformed = await verify('12ab');
    assert.equal(malformed.status, 400);
    assert.match(malformed.body.message, /six-digit/);

    const first = await verify(wrong);
    assert.equal(first.status, 400);
    assert.match(first.body.message, /Incorrect PIN/);
    assert.equal((await p.api('GET', pinUrl(task), { token: requester.token })).body.attemptsRemaining, 4);

    for (let i = 0; i < 3; i += 1) assert.equal((await verify(wrong)).status, 400);
    assert.equal((await verify(wrong)).status, 429, 'fifth wrong PIN locks it');
    assert.equal((await verify(pin)).status, 429, 'locked even for the right PIN');
  });

  test('F1.4 a rejected completion (below 100%) does not use up the verified PIN', async () => {
    const { requester, provider, task } = await workStarted();
    const { pin } = (await p.api('POST', pinUrl(task), { token: requester.token })).body;
    assert.equal((await p.api('POST', pinUrl(task, '/verify'), { token: provider.token, body: { pin } })).status, 200);

    const early = await progress(task, provider, { progressPercent: 90, note: 'Almost', markAsCompleted: true });
    assert.equal(early.status, 400);
    assert.match(early.body.message, /100%/);
    assert.equal(p.store.completionPins.find((r) => r.taskId === task.id).consumedAt ?? null, null, "PIN not used up");

    const done = await progress(task, provider, { progressPercent: 100, note: 'Done', markAsCompleted: true });
    assert.equal(done.status, 201, 'same PIN still works');
    assert.equal(done.body.completedWithPin, true);
    assert.equal(done.body.task.status, 'PAID', 'PIN handed over on site: the 100% report pays out at once');
    const again = await progress(task, provider, { progressPercent: 100, note: 'Again', markAsCompleted: true });
    assert.notEqual(again.status, 201, 'the PIN is single use');
  });

  test('F1.5 with no PIN, confirmation or dispute for 24 hours, the provider is paid automatically', async () => {
    const { requester, provider } = await pair();
    const { task } = await p.advanceTask('PENDING_CONFIRMATION', { requester, provider });
    const reported = p.store.activities.find((a) => a.taskId === task.id && a.action === 'PROGRESS_MARKED_COMPLETED');

    reported.createdAt = new Date(Date.now() - 23 * 3600 * 1000).toISOString();
    await p.api('GET', `/api/tasks/${task.id}`, { token: requester.token });
    assert.equal(p.dbTask(task.id).status, 'PENDING_CONFIRMATION', 'not yet: only 23 hours');

    reported.createdAt = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    await p.api('GET', `/api/tasks/${task.id}`, { token: requester.token });
    assert.equal(p.dbTask(task.id).status, 'PAID');
    assert.equal(p.dbTask(task.id).escrowStatus, 'RELEASED');
    assert.ok(p.store.activities.some((a) => a.taskId === task.id && a.action === 'COMPLETION_AUTO_CONFIRMED'));
  });

  test('F1.6 a dispute opened within 24 hours stops the automatic payout', async () => {
    const { requester, provider } = await pair();
    const { task } = await p.advanceTask('PENDING_CONFIRMATION', { requester, provider });
    const opened = await p.api('POST', `/api/tasks/${task.id}/disputes`, {
      token: requester.token, body: { reason: 'QUALITY_ISSUE', description: 'The sink still leaks after the repair.' },
    });
    assert.equal(opened.status, 201);
    p.store.activities.find((a) => a.taskId === task.id && a.action === 'PROGRESS_MARKED_COMPLETED').createdAt =
      new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    await p.api('GET', `/api/tasks/${task.id}`, { token: requester.token });
    assert.equal(p.dbTask(task.id).status, 'DISPUTED');
    assert.equal(p.dbTask(task.id).escrowStatus === 'RELEASED', false);
  });
});
