const crypto = require('node:crypto');
const { prisma, withTaskLock } = require('../../database/taskTransaction');
const tracking = require('../tracking/service');
const MAX_ATTEMPTS = 5;
// The PIN is handed over in person while the provider is still working or has just
// reported the job done (waiting for the requester).
const PIN_STATUSES = ['IN_PROGRESS', 'PENDING_CONFIRMATION'];
const TTL_MS = 30 * 60 * 1000;
const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });

function key() {
  const secret = process.env.TASK_PIN_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw fail('Task PIN encryption is not configured', 503);
  return crypto.createHash('sha256').update(`task-pin:${secret}`).digest();
}
function encrypt(pin, taskId) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(String(taskId)));
  const data = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
function decrypt(row) {
  const data = Buffer.from(row.encryptedPin, 'base64');
  const cipher = crypto.createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(String(row.taskId)));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
}
function bound(row, task) {
  return row && row.providerId === task.assignedProviderId && row.siteVersion === task.siteVersion
    && new Date(row.expiresAt).getTime() > Date.now();
}
async function taskFor(taskId, user) {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) throw fail('Task not found', 404);
  const owner = ['REQUESTER', 'CLIENT'].includes(user?.role) && user.id === task.createdById;
  const provider = user?.role === 'PROVIDER' && user.id === task.assignedProviderId;
  if (!owner && !provider) throw fail('Only task participants can access PIN verification', 403);
  return { task, owner };
}
async function eligible(task) {
  if (!PIN_STATUSES.includes(task.status) || task.escrowStatus !== 'HELD' || !task.assignedProviderId) {
    throw fail('PIN verification requires funded escrow and work in progress');
  }
  if (await prisma.dispute.findFirst({ where: { taskId: task.id, status: { in: ['OPEN', 'UNDER_REVIEW'] } } })) {
    throw fail('PIN verification is blocked by an active dispute');
  }
}
async function audit(taskId, actorId, action) {
  await prisma.taskActivityLog.create({ data: { taskId, actorId, action, message: action.split('_').join(' ') } });
}
async function status(taskId, user) {
  const { task, owner } = await taskFor(taskId, user);
  const row = await prisma.taskCompletionPin.findUnique({ where: { taskId } });
  if (!bound(row, task)) return { status: row ? 'EXPIRED' : 'PENDING' };
  const state = row.verifiedAt ? 'VERIFIED' : row.attempts >= MAX_ATTEMPTS ? 'LOCKED' : 'PENDING';
  return { status: state, expiresAt: row.expiresAt, attemptsRemaining: MAX_ATTEMPTS - row.attempts,
    ...(owner && state === 'PENDING' && PIN_STATUSES.includes(task.status) && task.escrowStatus === 'HELD' ? { pin: decrypt(row) } : {}) };
}
async function issue(taskId, user) {
  return withTaskLock(taskId, async () => {
    const { task, owner } = await taskFor(taskId, user);
    if (!owner) throw fail('Only the requester can obtain the PIN', 403);
    await eligible(task);
    const row = await prisma.taskCompletionPin.findUnique({ where: { taskId } });
    if (!bound(row, task)) {
      const data = { providerId: task.assignedProviderId, siteVersion: task.siteVersion,
        encryptedPin: encrypt(String(crypto.randomInt(0, 1000000)).padStart(6, '0'), taskId),
        expiresAt: new Date(Date.now() + TTL_MS), attempts: 0, verifiedAt: null, consumedAt: null };
      await prisma.taskCompletionPin.upsert({ where: { taskId }, create: { taskId, ...data }, update: data });
      await audit(taskId, user.id, 'COMPLETION_PIN_ISSUED');
    }
    return status(taskId, user);
  });
}
async function verify(taskId, pin, user) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) throw fail('Enter a six-digit PIN', 400);
  const result = await withTaskLock(taskId, async () => {
    const { task, owner } = await taskFor(taskId, user);
    if (owner) throw fail('Only the assigned provider can verify the PIN', 403);
    await eligible(task);
    await tracking.requireValidVerification(task, user.id);
    const row = await prisma.taskCompletionPin.findUnique({ where: { taskId } });
    if (!bound(row, task)) throw fail('PIN missing or expired; ask requester for a new PIN');
    if (row.verifiedAt) throw fail('PIN already verified');
    if (row.attempts >= MAX_ATTEMPTS) throw fail('PIN attempts locked until expiry', 429);
    if (!crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(decrypt(row)))) {
      const attempts = row.attempts + 1;
      await prisma.taskCompletionPin.update({ where: { taskId }, data: { attempts } });
      await audit(taskId, user.id, attempts === MAX_ATTEMPTS ? 'COMPLETION_PIN_LOCKED' : 'COMPLETION_PIN_REJECTED');
      // Return the error so the transaction commits the failed attempt.
      return { error: fail(attempts === MAX_ATTEMPTS ? 'PIN attempts locked until expiry' : 'Incorrect PIN', attempts === MAX_ATTEMPTS ? 429 : 400) };
    }
    // Job already reported done: the PIN is the requester's confirmation, so use it up now.
    const confirmsCompletion = task.status === 'PENDING_CONFIRMATION';
    const now = new Date();
    await prisma.taskCompletionPin.update({ where: { taskId }, data: { verifiedAt: now, ...(confirmsCompletion ? { consumedAt: now } : {}) } });
    await audit(taskId, user.id, 'COMPLETION_PIN_VERIFIED');
    return { status: 'VERIFIED', confirmsCompletion };
  });
  if (result.error) throw result.error;
  if (!result.confirmsCompletion) return { status: result.status };
  // Settled after the PIN commits, so a failed payout can be retried without losing the PIN.
  const settlement = await require('./service').finalizeCompletion(taskId, {
    actorId: user.id,
    action: 'COMPLETION_CONFIRMED_BY_PIN',
    message: "Provider entered the requester's completion PIN; completion confirmed.",
  });
  return { status: result.status, completed: true, ...settlement };
}
/**
 * A PIN verified while the job was in progress turns the provider's 100% report into
 * the requester's confirmation. Uses the PIN up and returns true; false when there is none.
 */
async function consumeIfVerified(task) {
  const row = await prisma.taskCompletionPin.findUnique({ where: { taskId: task.id } });
  if (!bound(row, task) || !row.verifiedAt || row.consumedAt) return false;
  await prisma.taskCompletionPin.update({ where: { taskId: task.id }, data: { consumedAt: new Date() } });
  return true;
}
module.exports = { status, issue, verify, consumeIfVerified };
