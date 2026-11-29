const { prisma } = require('../../database/taskTransaction');

async function getTaskById(taskId) {
  return prisma.task.findUnique({
    where: { id: taskId },
    include: {
      createdBy: {
        select: { id: true, name: true, email: true, role: true },
      },
      assignedProvider: {
        select: { id: true, name: true, email: true, role: true },
      },
      bids: {
        where: { status: 'ACCEPTED' },
        select: { id: true, providerId: true, price: true, status: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
    },
  });
}

async function createPaymentTransaction(data) {
  return prisma.paymentTransaction.create({
    data,
    include: {
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          escrowStatus: true,
          paymentStatus: true,
          budget: true,
        },
      },
    },
  });
}

async function getPaymentByCheckoutSessionId(checkoutSessionId) {
  return prisma.paymentTransaction.findFirst({
    where: { checkoutSessionId },
  });
}

async function updatePaymentStatus(id, data) {
  return prisma.paymentTransaction.update({
    where: { id },
    data,
  });
}

async function updateTaskState(taskId, data) {
  return prisma.task.update({
    where: { id: taskId },
    data,
  });
}

async function listPaymentsByPayer(payerId) {
  return prisma.paymentTransaction.findMany({
    where: { payerId },
    include: {
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          paymentStatus: true,
          escrowStatus: true,
          budget: true,
        },
      },
      provider: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function listProviderSettlements(providerId) {
  return prisma.paymentTransaction.findMany({
    where: { providerId, type: 'ESCROW_RELEASE', status: 'SUCCESS', lifecycleStatus: 'RELEASED' },
    select: {
      id: true, taskId: true, amount: true, providerPayoutAmount: true,
      task: {
        select: {
          status: true, escrowStatus: true, paymentStatus: true,
          payments: { where: { type: 'ESCROW_REFUND', status: 'REFUNDED' }, select: { id: true } },
          disputes: { where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } }, select: { id: true } },
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function listPaymentsByTask(taskId) {
  return prisma.paymentTransaction.findMany({
    where: { taskId },
    include: {
      payer: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      provider: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function findLatestSuccessfulEscrowDeposit(taskId) {
  return prisma.paymentTransaction.findFirst({
    where: {
      taskId,
      type: 'ESCROW_DEPOSIT',
      status: 'SUCCESS',
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function findSuccessfulEscrowRelease(taskId) {
  return prisma.paymentTransaction.findFirst({
    where: {
      taskId,
      type: 'ESCROW_RELEASE',
      status: 'SUCCESS',
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function hasProviderCompletionConfirmation(taskId, providerId) {
  return Boolean(await prisma.taskActivityLog.findFirst({
    where: { taskId, actorId: providerId, action: 'PROGRESS_MARKED_COMPLETED' },
    select: { id: true },
  }));
}

async function hasActiveDispute(taskId) {
  return Boolean(await prisma.dispute.findFirst({
    where: { taskId, status: { in: ['OPEN', 'UNDER_REVIEW'] } },
    select: { id: true },
  }));
}

async function getPlatformFeeConfig() {
  if (!prisma.platformFeeConfig) return null;
  return prisma.platformFeeConfig.findUnique({ where: { id: 1 } });
}

async function createTaskActivity(data) {
  return prisma.taskActivityLog.create({ data });
}

module.exports = {
  getTaskById,
  createPaymentTransaction,
  getPaymentByCheckoutSessionId,
  updatePaymentStatus,
  updateTaskState,
  listPaymentsByPayer,
  listProviderSettlements,
  listPaymentsByTask,
  findLatestSuccessfulEscrowDeposit,
  findSuccessfulEscrowRelease,
  hasProviderCompletionConfirmation,
  hasActiveDispute,
  getPlatformFeeConfig,
  createTaskActivity,
};
