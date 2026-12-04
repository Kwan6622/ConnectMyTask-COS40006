// Client feedback round (2026-12-04): provider cancellation, reminders before bids
// expire, in-app chat with phone sharing by consent, one job at a time and time planning.
const assert = require('node:assert/strict');
const { test, before, after, describe } = require('node:test');
const { startPlatform } = require('./support/platformHarness');

let p;
before(async () => { p = await startPlatform(); });
after(async () => { await p.close(); });

const HOUR = 3600 * 1000;
const row = (id) => p.store.tasks.find((t) => t.id === id);
const user = (id) => p.store.users.find((u) => u.id === id);
const notes = (id) => p.store.notifications.filter((n) => n.recipientId === id).map((n) => n.message);
const inHours = (h) => new Date(Date.now() + h * HOUR).toISOString();
const cancel = (provider, taskId, body) => p.api('POST', `/api/tasks/${taskId}/provider-cancel`, { token: provider.token, body });

describe('G1 Provider cancels an assigned job', () => {
  test('G1.1 a reason is required; OTHER needs an explanation', async () => {
    const requester = await p.signup('CLIENT');
    const provider = await p.signup('PROVIDER');
    const { task } = await p.advanceTask('ASSIGNED', { requester, provider });
    assert.equal((await cancel(provider, task.id, {})).status, 400);
    assert.equal((await cancel(provider, task.id, { reasonCode: 'OTHER', note: 'busy' })).status, 400);
    assert.equal((await cancel(requester, task.id, { reasonCode: 'PERSONAL_EMERGENCY' })).status, 403);
    assert.equal(row(task.id).status, 'ASSIGNED');
  });

  test('G1.2 early cancel before the deposit: task reopens, bid withdrawn, no warning, requester told why', async () => {
    const requester = await p.signup('CLIENT');
    const provider = await p.signup('PROVIDER');
    const { task } = await p.advanceTask('ASSIGNED', { requester, provider });
    const res = await cancel(provider, task.id, { reasonCode: 'SCHEDULE_CONFLICT', note: 'Double booked that day' });
    assert.equal(res.status, 200);
    assert.equal(res.body.penalised, false);
    const t = row(task.id);
    assert.equal(t.status, 'OPEN');
    assert.equal(t.assignedProviderId, null);
    assert.equal(t.escrowStatus, 'NONE');
    assert.ok(p.store.bids.filter((b) => b.taskId === task.id && b.providerId === provider.id).every((b) => b.status === 'WITHDRAWN'));
    assert.equal(user(provider.id).warningCount || 0, 0);
    assert.ok(notes(requester.id).some((m) => /cancelled .*Schedule conflict: Double booked/.test(m)));
    assert.ok(p.store.activities.some((a) => a.taskId === task.id && a.action === 'PROVIDER_CANCELLED'));
    // The same provider cannot bid again on this task.
    assert.notEqual((await p.api('POST', `/api/tasks/${task.id}/bids`, { token: provider.token, body: { amount: 500000 } })).status, 201);
  });

  test('G1.3 after the deposit: refunded, the other bids reopen, and a late own-fault cancel costs a warning', async () => {
    const requester = await p.signup('CLIENT');
    const provider = await p.signup('PROVIDER');
    const other = await p.signup('PROVIDER');
    const created = (await p.api('POST', '/api/tasks', { token: requester.token, body: p.taskPayload({ dueDate: inHours(10) }) })).body;
    const bid = (await p.api('POST', `/api/tasks/${created.id}/bids`, { token: provider.token, body: { amount: 600000 } })).body;
    await p.api('POST', `/api/tasks/${created.id}/bids`, { token: other.token, body: { amount: 650000 } });
    assert.equal((await p.api('PATCH', `/api/tasks/${created.id}/assign-provider`, { token: requester.token, body: { bidId: bid.id } })).status, 200);
    const checkout = (await p.api('POST', '/api/payments/create', { token: requester.token, body: { taskId: created.id, flow: 'ESCROW_DEPOSIT' } })).body;
    p.payCheckout(checkout.sessionId);
    await p.api('POST', '/api/payments/confirm-session', { token: requester.token, body: { sessionId: checkout.sessionId } });
    assert.equal(row(created.id).escrowStatus, 'HELD');

    const res = await cancel(provider, created.id, { reasonCode: 'PERSONAL_EMERGENCY' });
    assert.equal(res.status, 200);
    assert.equal(res.body.penalised, true, 'deadline within 24 hours');
    assert.equal(user(provider.id).warningCount, 1);
    const t = row(created.id);
    assert.equal(t.status, 'BIDDING');
    assert.equal(t.escrowStatus, 'NONE');
    assert.ok(p.store.payments.some((pay) => pay.taskId === created.id && pay.type === 'ESCROW_REFUND'));
    assert.equal(p.store.bids.find((b) => b.taskId === created.id && b.providerId === other.id).status, 'PENDING');
    assert.ok(notes(requester.id).some((m) => /deposit has been refunded/.test(m) && /other bids are open again/.test(m)));
  });

  test('G1.4 a late cancel for a requester-side reason is not penalised', async () => {
    const requester = await p.signup('CLIENT');
    const provider = await p.signup('PROVIDER');
    const { task } = await p.advanceTask('ASSIGNED', { requester, provider, payload: { dueDate: inHours(5) } });
    const res = await cancel(provider, task.id, { reasonCode: 'REQUESTER_UNREACHABLE' });
    assert.equal(res.status, 200);
    assert.equal(res.body.penalised, false);
    assert.equal(user(provider.id).warningCount || 0, 0);
  });

  test('G1.5 once work has started the provider must open a dispute instead', async () => {
    const requester = await p.signup('CLIENT');
    const provider = await p.signup('PROVIDER');
    const { task } = await p.advanceTask('VERIFIED', { requester, provider });
    await p.api('POST', `/api/tasks/${task.id}/progress`, { token: provider.token, body: { progressPercent: 25, note: 'Started' } });
    const res = await cancel(provider, task.id, { reasonCode: 'PERSONAL_EMERGENCY' });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /dispute/);
  });
});

describe('G2 Reminders before bids expire', () => {
  test('G2.1 the requester is reminded once 24 hours before and once 2 hours before the deadline', async () => {
    const requester = await p.signup('CLIENT');
    const provider = await p.signup('PROVIDER');
    const task = (await p.api('POST', '/api/tasks', { token: requester.token, body: p.taskPayload() })).body;
    await p.api('POST', `/api/tasks/${task.id}/bids`, { token: provider.token, body: { amount: 600000 } });
    const reminders = () => notes(requester.id).filter((m) => /bid\(s\) waiting and the deadline is in/.test(m));

    await p.api('GET', '/api/tasks', { token: provider.token });
    assert.equal(reminders().length, 0, 'deadline a week away');

    row(task.id).dueDate = new Date(Date.now() + 20 * HOUR);
    await p.api('GET', '/api/tasks', { token: provider.token });
    await p.api('GET', '/api/tasks', { token: provider.token });
    assert.equal(reminders().length, 1);
    assert.match(reminders()[0], /about 20 hour/);

    row(task.id).dueDate = new Date(Date.now() + 1.5 * HOUR);
    await p.api('GET', '/api/tasks', { token: provider.token });
    assert.equal(reminders().length, 2);
    assert.equal(row(task.id).assignReminderStage, 2);
  });
});

describe('G3 In-app chat and phone sharing by consent', () => {
  test('G3.1 chat opens on assignment; only the two parties use it; phone numbers in messages are masked', async () => {
    const requester = await p.signup('CLIENT', { phone: '0912345678' });
    const provider = await p.signup('PROVIDER', { phone: '0987654321' });
    const outsider = await p.signup('PROVIDER');
    const task = (await p.api('POST', '/api/tasks', { token: requester.token, body: p.taskPayload() })).body;
    const before = await p.api('GET', `/api/tasks/${task.id}/messages`, { token: requester.token });
    assert.equal(before.body.canSend, false);
    assert.equal((await p.api('POST', `/api/tasks/${task.id}/messages`, { token: requester.token, body: { body: 'hi' } })).status, 409);

    const bid = (await p.api('POST', `/api/tasks/${task.id}/bids`, { token: provider.token, body: { amount: 600000 } })).body;
    await p.api('PATCH', `/api/tasks/${task.id}/assign-provider`, { token: requester.token, body: { bidId: bid.id } });

    const sent = await p.api('POST', `/api/tasks/${task.id}/messages`, { token: requester.token, body: { body: 'Gate code 1234, call 0912 345 678 if lost' } });
    assert.equal(sent.status, 200);
    assert.equal(sent.body.masked, true);
    assert.doesNotMatch(sent.body.body, /0912/);
    assert.match(sent.body.body, /Gate code 1234/);
    assert.ok(notes(provider.id).some((m) => /New message about/.test(m)));

    await p.api('POST', `/api/tasks/${task.id}/messages`, { token: provider.token, body: { body: 'On my way at 9am' } });
    const seen = await p.api('GET', `/api/tasks/${task.id}/messages`, { token: provider.token });
    assert.equal(seen.body.messages.length, 2);
    assert.equal(seen.body.messages[1].mine, true);
    assert.equal((await p.api('GET', `/api/tasks/${task.id}/messages`, { token: outsider.token })).status, 403);

    // Task payloads no longer carry phone numbers.
    const viewed = await p.api('GET', `/api/tasks/${task.id}`, { token: provider.token });
    assert.equal(viewed.body.createdBy?.phone, undefined);
  });

  test('G3.2 a phone number is shown only after its owner shares it; a provider who cancels loses the chat', async () => {
    const requester = await p.signup('CLIENT', { phone: '0912000111' });
    const provider = await p.signup('PROVIDER', { phone: '0987000222' });
    const { task } = await p.advanceTask('ASSIGNED', { requester, provider });

    let contact = await p.api('GET', `/api/tasks/${task.id}/contact`, { token: provider.token });
    assert.equal(contact.status, 200);
    assert.equal(contact.body.other.phone, null);
    assert.equal(contact.body.me.sharedPhone, false);

    assert.equal((await p.api('PUT', `/api/tasks/${task.id}/contact`, { token: requester.token, body: { shared: true } })).status, 200);
    contact = await p.api('GET', `/api/tasks/${task.id}/contact`, { token: provider.token });
    assert.equal(contact.body.other.phone, '0912000111');
    // Sharing is one-way: the provider's number stays hidden from the requester.
    assert.equal((await p.api('GET', `/api/tasks/${task.id}/contact`, { token: requester.token })).body.other.phone, null);

    await p.api('PUT', `/api/tasks/${task.id}/contact`, { token: requester.token, body: { shared: false } });
    assert.equal((await p.api('GET', `/api/tasks/${task.id}/contact`, { token: provider.token })).body.other.phone, null);

    await cancel(provider, task.id, { reasonCode: 'SCOPE_CHANGED' });
    assert.equal((await p.api('GET', `/api/tasks/${task.id}/messages`, { token: provider.token })).status, 403);
  });
});

describe('G4 One job at a time', () => {
  test('G4.1 a provider cannot check in to a second job while another is in progress, and can once it is reported done', async () => {
    const provider = await p.signup('PROVIDER');
    const requesterA = await p.signup('CLIENT');
    const requesterB = await p.signup('CLIENT');
    const a = await p.advanceTask('VERIFIED', { requester: requesterA, provider });
    await p.api('POST', `/api/tasks/${a.task.id}/progress`, { token: provider.token, body: { progressPercent: 25, note: 'Started' } });
    assert.equal(row(a.task.id).status, 'IN_PROGRESS');

    const b = await p.advanceTask('FUNDED', { requester: requesterB, provider });
    const blocked = await p.api('POST', `/api/tracking/tasks/${b.task.id}/verify`, { token: provider.token, body: p.gpsFix(row(b.task.id)) });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, 'ANOTHER_TASK_IN_PROGRESS');

    await p.api('POST', `/api/tasks/${a.task.id}/progress`, { token: provider.token, body: { progressPercent: 100, note: 'Done', markAsCompleted: true } });
    assert.equal(row(a.task.id).status, 'PENDING_CONFIRMATION');
    const ok = await p.api('POST', `/api/tracking/tasks/${b.task.id}/verify`, { token: provider.token, body: p.gpsFix(row(b.task.id)) });
    assert.equal(ok.status, 201);
  });
});

describe('G5 Time planning', () => {
  test('G5.1 bids carry a planned start and length; overlaps with held jobs and starts past the deadline are refused', async () => {
    const provider = await p.signup('PROVIDER');
    const requesterA = await p.signup('CLIENT');
    const requesterB = await p.signup('CLIENT');

    const taskA = (await p.api('POST', '/api/tasks', { token: requesterA.token, body: p.taskPayload({ dueDate: inHours(72), estimatedHours: 3 }) })).body;
    assert.equal(row(taskA.id).estimatedHours, 3);
    const bidA = await p.api('POST', `/api/tasks/${taskA.id}/bids`, { token: provider.token, body: { amount: 600000, proposedStartAt: inHours(24), estimatedHours: 2 } });
    assert.equal(bidA.status, 201);
    await p.api('PATCH', `/api/tasks/${taskA.id}/assign-provider`, { token: requesterA.token, body: { bidId: bidA.body.id } });
    assert.ok(row(taskA.id).scheduledStartAt, 'planned start copied onto the task');
    assert.equal(row(taskA.id).estimatedHours, 2);

    const taskB = (await p.api('POST', '/api/tasks', { token: requesterB.token, body: p.taskPayload({ dueDate: inHours(72), category: 'CLEANING' }) })).body;
    assert.equal(row(taskB.id).estimatedHours, 3, 'category default');

    const afterDeadline = await p.api('POST', `/api/tasks/${taskB.id}/bids`, { token: provider.token, body: { amount: 500000, proposedStartAt: inHours(70), estimatedHours: 4 } });
    assert.equal(afterDeadline.status, 400);
    assert.equal(afterDeadline.body.code, 'SCHEDULE_AFTER_DEADLINE');

    const clash = await p.api('POST', `/api/tasks/${taskB.id}/bids`, { token: provider.token, body: { amount: 500000, proposedStartAt: inHours(25), estimatedHours: 2 } });
    assert.equal(clash.status, 409);
    assert.equal(clash.body.code, 'SCHEDULE_CONFLICT');
    assert.match(clash.body.message, /clashes with a job you already have/);

    // Same site, so the gap needed is the 15-minute minimum: starting 30 minutes after job A ends is fine.
    const free = await p.api('POST', `/api/tasks/${taskB.id}/bids`, { token: provider.token, body: { amount: 500000, proposedStartAt: inHours(26.5), estimatedHours: 2 } });
    assert.equal(free.status, 201);

    const plan = await p.api('GET', '/api/tasks/provider/schedule/me', { token: provider.token });
    assert.equal(plan.status, 200);
    assert.equal(plan.body.items.length, 1);
    assert.equal(plan.body.items[0].taskId, taskA.id);
    assert.equal(plan.body.totalHours, 2);
  });

  test('G5.2 the requester cannot assign a bid whose time now clashes with a job the provider took since', async () => {
    const provider = await p.signup('PROVIDER');
    const requesterA = await p.signup('CLIENT');
    const requesterB = await p.signup('CLIENT');
    const taskA = (await p.api('POST', '/api/tasks', { token: requesterA.token, body: p.taskPayload({ dueDate: inHours(72) }) })).body;
    const taskB = (await p.api('POST', '/api/tasks', { token: requesterB.token, body: p.taskPayload({ dueDate: inHours(72) }) })).body;
    const start = inHours(30);
    const bidA = (await p.api('POST', `/api/tasks/${taskA.id}/bids`, { token: provider.token, body: { amount: 600000, proposedStartAt: start, estimatedHours: 2 } })).body;
    const bidB = (await p.api('POST', `/api/tasks/${taskB.id}/bids`, { token: provider.token, body: { amount: 600000, proposedStartAt: start, estimatedHours: 2 } })).body;
    assert.equal((await p.api('PATCH', `/api/tasks/${taskA.id}/assign-provider`, { token: requesterA.token, body: { bidId: bidA.id } })).status, 200);
    const res = await p.api('PATCH', `/api/tasks/${taskB.id}/assign-provider`, { token: requesterB.token, body: { bidId: bidB.id } });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'SCHEDULE_CONFLICT');
    assert.equal(row(taskB.id).assignedProviderId, null);
  });
});
