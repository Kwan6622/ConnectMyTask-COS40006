const { prisma } = require('../../database/taskTransaction');

const userLiteSelect = {
  id: true,
  name: true,
  role: true,
  profilePhotoUrl: true,
};

async function findTaskForRating(taskId) {
  return prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      title: true,
      status: true,
      createdById: true,
      assignedProviderId: true,
      escrowStatus: true, paymentStatus: true,
      payments: { where: { type: { in: ['ESCROW_RELEASE', 'ESCROW_REFUND'] } },
        select: { type: true, status: true, lifecycleStatus: true, providerId: true } },
    },
  });
}

async function findExistingRating(taskId) {
  return prisma.rating.findFirst({ where: { taskId } });
}

async function lockProviderForRating(userId) {
  await prisma.$queryRaw`SELECT id FROM "USERS" WHERE id = ${userId} FOR UPDATE`;
}

async function createRating(data) {
  return prisma.rating.create({
    data,
    include: {
      fromUser: { select: userLiteSelect },
      toUser: { select: userLiteSelect },
      task: {
        select: {
          id: true,
          title: true,
          status: true,
        },
      },
    },
  });
}

async function listRatingsForUser(userId) {
  return prisma.rating.findMany({
    where: { toUserId: userId },
    include: {
      fromUser: { select: userLiteSelect },
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          category: true,
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function getRatingStatsForUser(userId) {
  return prisma.rating.aggregate({
    where: { toUserId: userId },
    _avg: {
      rating: true,
    },
    _count: {
      rating: true,
    },
  });
}

async function listLatestCommentRatingsForUser(userId, limit = 5) {
  return prisma.rating.findMany({
    where: {
      toUserId: userId,
      comment: {
        not: null,
      },
    },
    include: {
      fromUser: { select: userLiteSelect },
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          category: true,
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
}

async function updateUserRating(userId, value) {
  return prisma.user.update({
    where: { id: userId },
    data: {
      rating: value,
    },
  });
}

module.exports = {
  lockProviderForRating,
  findTaskForRating,
  findExistingRating,
  createRating,
  listRatingsForUser,
  getRatingStatsForUser,
  listLatestCommentRatingsForUser,
  updateUserRating,
};
