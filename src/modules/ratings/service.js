const ratingsRepository = require('./repository');

const { withTaskLock } = require('../../database/taskTransaction');
const { createRatingSchema } = require('./validation');

function isSettled(task) {
  return task.status === 'PAID' && task.escrowStatus === 'RELEASED' && task.paymentStatus === 'RELEASED'
    && task.payments.some(p => p.type === 'ESCROW_RELEASE' && p.status === 'SUCCESS'
      && p.lifecycleStatus === 'RELEASED' && p.providerId === task.assignedProviderId)
    && !task.payments.some(p => p.type === 'ESCROW_REFUND' && p.status === 'REFUNDED');
}

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function toRole(role) {
  return String(role || '').toUpperCase();
}

function assertAuthenticated(currentUser) {
  if (!currentUser?.id) {
    const err = new Error('Unauthorized');
    err.statusCode = 401;
    throw err;
  }
}

function resolveRatingDirection(task, currentUser) {
  const userId = Number(currentUser.id);

  if (['REQUESTER', 'CLIENT'].includes(toRole(currentUser.role)) && Number(task.createdById) === userId) {
    if (Number(task.assignedProviderId) === userId) throw Object.assign(new Error('Self-rating is not allowed'), { statusCode: 400 });
    if (!task.assignedProviderId) {
      const err = new Error('This task has no assigned provider to review');
      err.statusCode = 400;
      throw err;
    }
    return {
      fromUserId: userId,
      toUserId: Number(task.assignedProviderId),
      direction: 'REQUESTER_TO_PROVIDER',
    };
  }

  const err = new Error('Only the task requester can rate the assigned provider');
  err.statusCode = 403;
  throw err;
}

async function recalculateUserRating(userId, persist = false) {
  const stats = await ratingsRepository.getRatingStatsForUser(userId);
  const averageRating = Number(stats?._avg?.rating || 0);
  const totalReviews = Number(stats?._count?.rating || 0);

  const roundedAverage = totalReviews > 0 ? Number(averageRating.toFixed(2)) : 0;
  if (persist) await ratingsRepository.updateUserRating(userId, roundedAverage);

  return {
    averageRating: roundedAverage,
    totalReviews,
  };
}

async function createRating(payload, currentUser) {
  assertAuthenticated(currentUser);
  const parsed = createRatingSchema.safeParse(payload);
  if (!parsed.success) throw Object.assign(new Error('Provide a 1–5 star rating and a comment of at most 500 characters'), { statusCode: 400 });
  const { taskId, rating, comment, toUserId } = parsed.data;
  try {
    return await withTaskLock(taskId, async () => {
      const task = await ratingsRepository.findTaskForRating(taskId);
      if (!task) throw Object.assign(new Error('Task not found'), { statusCode: 404 });
      const direction = resolveRatingDirection(task, currentUser);
      if (!isSettled(task)) throw Object.assign(new Error('Ratings require requester confirmation and successful escrow settlement'), { statusCode: 400 });
      if (toUserId != null && toUserId !== direction.toUserId) throw Object.assign(new Error('Invalid review target'), { statusCode: 400 });
      if (await ratingsRepository.findExistingRating(taskId)) throw Object.assign(new Error('This task already has an immutable review'), { statusCode: 409 });
      // Serialize aggregates across different tasks for the same provider.
      await ratingsRepository.lockProviderForRating(direction.toUserId);
      const record = await ratingsRepository.createRating({ taskId, fromUserId: direction.fromUserId,
        toUserId: direction.toUserId, rating, comment: comment || null });
      const summary = await recalculateUserRating(direction.toUserId, true);
      return { ...record, summary, direction: direction.direction };
    });
  } catch (error) {
    if (error.code === 'P2002') throw Object.assign(new Error('This task already has an immutable review'), { statusCode: 409 });
    throw error;
  }
}

async function getUserRatings(userIdRaw) {
  const userId = toNumber(userIdRaw);
  if (!Number.isInteger(userId) || userId <= 0) {
    const err = new Error('Invalid user id');
    err.statusCode = 400;
    throw err;
  }

  const ratings = await ratingsRepository.listRatingsForUser(userId);
  const summary = await recalculateUserRating(userId);

  return {
    userId,
    averageRating: summary.averageRating,
    totalReviews: summary.totalReviews,
    ratings,
  };
}

async function getMyTaskRatingStatus(taskIdRaw, currentUser) {
  assertAuthenticated(currentUser);
  const taskId = toNumber(taskIdRaw);
  if (!Number.isInteger(taskId) || taskId <= 0) {
    const err = new Error('Invalid task id');
    err.statusCode = 400;
    throw err;
  }

  const task = await ratingsRepository.findTaskForRating(taskId);
  if (!task) {
    const err = new Error('Task not found');
    err.statusCode = 404;
    throw err;
  }

  if (Number(task.createdById) === Number(currentUser.id) && ['REQUESTER', 'CLIENT'].includes(toRole(currentUser.role)) && !task.assignedProviderId) {
    return { canRate: false, hasRated: false, reason: 'Awaiting provider assignment and successful settlement', rating: null };
  }
  const direction = resolveRatingDirection(task, currentUser);
  const existing = await ratingsRepository.findExistingRating(task.id);
  return {
    canRate: !existing && isSettled(task),
    hasRated: Boolean(existing),
    reason: isSettled(task) ? null : 'Awaiting requester confirmation and successful settlement',
    toUserId: direction.toUserId,
    direction: direction.direction,
    rating: existing || null,
    isRequester: true,
  };
}

async function getProviderRatingSummary(providerIdRaw) {
  const providerId = toNumber(providerIdRaw);
  if (!Number.isInteger(providerId) || providerId <= 0) {
    const err = new Error('Invalid provider id');
    err.statusCode = 400;
    throw err;
  }

  const summary = await recalculateUserRating(providerId);
  const latestComments = await ratingsRepository.listLatestCommentRatingsForUser(providerId, 5);
  const latestCommentsCount = latestComments.length;

  return {
    providerId,
    averageRating: summary.averageRating,
    totalReviews: summary.totalReviews,
    latestCommentsCount,
    latestComments,
  };
}

module.exports = {
  createRating,
  getUserRatings,
  getMyTaskRatingStatus,
  getProviderRatingSummary,
};
