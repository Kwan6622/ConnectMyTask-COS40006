const { prisma } = require('../../database/taskTransaction');

const personSelect = { id: true, name: true, phone: true, profilePhotoUrl: true };

/** The task with the two people who may talk about it (phones are only read here, never sent as-is). */
async function getTaskParticipants(taskId) {
  return prisma.task.findFirst({
    where: { id: taskId, isDeleted: false },
    select: {
      id: true,
      title: true,
      status: true,
      createdById: true,
      assignedProviderId: true,
      createdBy: { select: personSelect },
      assignedProvider: { select: personSelect },
    },
  });
}

/** The latest messages of a task, oldest first. */
async function listMessages(taskId, limit = 200) {
  const rows = await prisma.taskMessage.findMany({
    where: { taskId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: { id: true, taskId: true, senderId: true, body: true, readAt: true, createdAt: true },
  });
  return rows.reverse();
}

async function createMessage(data) {
  return prisma.taskMessage.create({
    data,
    select: { id: true, taskId: true, senderId: true, body: true, readAt: true, createdAt: true },
  });
}

/** Marks everything the other side sent as read by `readerId`. */
async function markRead(taskId, readerId, now = new Date()) {
  const result = await prisma.taskMessage.updateMany({
    where: { taskId, senderId: { not: readerId }, readAt: null },
    data: { readAt: now },
  });
  return result.count;
}

async function countUnreadFrom(taskId, senderId) {
  return prisma.taskMessage.count({ where: { taskId, senderId, readAt: null } });
}

async function listContactShares(taskId) {
  return prisma.taskContactShare.findMany({ where: { taskId }, select: { userId: true, createdAt: true } });
}

async function shareContact(taskId, userId) {
  return prisma.taskContactShare.upsert({
    where: { taskId_userId: { taskId, userId } },
    create: { taskId, userId },
    update: {},
  });
}

async function unshareContact(taskId, userId) {
  await prisma.taskContactShare.deleteMany({ where: { taskId, userId } });
}

module.exports = {
  getTaskParticipants,
  listMessages,
  createMessage,
  markRead,
  countUnreadFrom,
  listContactShares,
  shareContact,
  unshareContact,
};
