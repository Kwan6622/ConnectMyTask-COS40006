const { prisma } = require('../../database/prisma');

async function createBid(data) {
  return prisma.bid.create({
    data,
    include: {
      provider: {
        select: {
          id: true,
          name: true,
          email: true,
          profilePhotoUrl: true,
          skills: true,
        },
      },
    },
  });
}

async function getTaskById(id) {
  return prisma.task.findUnique({
    where: { id },
    include: {
      createdBy: {
        select: {
          id: true,
          name: true,
          role: true,
          profilePhotoUrl: true,
        },
      },
      _count: {
        select: { bids: true },
      },
    },
  });
}

async function listBidsForTask(taskId) {
  return prisma.bid.findMany({
    where: { taskId },
    include: {
      provider: {
        select: {
          id: true,
          name: true,
          email: true,
          profilePhotoUrl: true,
          skills: true,
          providerProfile: { select: { specialties: true } },
          ratingsReceived: { select: { rating: true } },
          _count: {
            select: {
              tasksAssigned: { where: { status: { in: ['COMPLETED', 'PAID'] } } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function listBidsForProvider(providerId) {
  return prisma.bid.findMany({
    where: { providerId },
    include: {
      task: {
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function updateTaskStatus(taskId, status) {
  return prisma.task.update({
    where: { id: taskId },
    data: { status },
  });
}

async function markTaskAsBidding(taskId, biddingStartedAt, biddingEndsAt) {
  return prisma.task.update({
    where: { id: taskId },
    data: {
      status: 'BIDDING',
      biddingStartedAt,
      biddingEndsAt,
    },
  });
}

async function findBidById(id) {
  return prisma.bid.findUnique({ where: { id } });
}

/** The provider's bid on a task, whatever its status (one bid per provider per task). */
async function findProviderBid(taskId, providerId) {
  return prisma.bid.findFirst({ where: { taskId, providerId } });
}

module.exports = {
  createBid,
  findBidById,
  findProviderBid,
  getTaskById,
  listBidsForTask,
  listBidsForProvider,
  updateTaskStatus,
  markTaskAsBidding,
};
