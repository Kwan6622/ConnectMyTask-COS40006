const { prisma } = require('../../database/taskTransaction');

// Requesters are not rated (only providers are), so no rating here.
const requesterSelect = {
  id: true,
  name: true,
  email: true,
  profilePhotoUrl: true,
};

const providerSelect = {
  id: true,
  name: true,
  email: true,
  profilePhotoUrl: true,
  skills: true,
  providerProfile: {
    select: {
      city: true,
      specialties: true,
      safetyComplianceAgreed: true,
      certificates: {
        select: {
          id: true,
          title: true,
          fileUrl: true,
          certificateType: true,
          verificationStatus: true,
        },
        orderBy: [{ uploadedAt: 'desc' }, { id: 'desc' }],
      },
    },
  },
};

const activityActorSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  profilePhotoUrl: true,
};

async function createTask(data) {
  return prisma.task.create({ data });
}

async function listTasks(filters) {
  const where = { isDeleted: false };
  if (filters.status) {
    where.status = filters.status;
  } else {
    where.status = {
      notIn: ['COMPLETED', 'PAID', 'CANCELLED', 'EXPIRED'],
    };
  }
  if (filters.category) {
    where.category = filters.category;
  }

  return prisma.task.findMany({
    where,
    include: {
      createdBy: { select: requesterSelect },
      assignedProvider: { select: providerSelect },
      _count: {
        select: {
          bids: true,
          disputes: true,
        },
      },
      progressUpdates: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: {
          id: true,
          progressPercent: true,
          milestoneStatus: true,
          createdAt: true,
        },
      },
      subtasks: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

// Private: the requester's home address (ward + street). Never put this on a task payload.
async function getUserHomeAddress(userId) {
  return prisma.user.findUnique({ where: { id: userId }, select: { locationId: true, streetAddress: true, homeLatitude: true, homeLongitude: true } });
}

async function getProviderProfileByUserId(userId) {
  return prisma.providerProfile.findUnique({
    where: { userId },
    select: {
      userId: true,
      city: true,
      specialties: true,
      safetyComplianceAgreed: true,
    },
  });
}

async function getTaskById(id) {
  return prisma.task.findFirst({
    where: { id, isDeleted: false },
    include: {
      createdBy: { select: requesterSelect },
      assignedProvider: { select: providerSelect },
      bids: {
        include: {
          provider: { select: providerSelect },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      reviews: true,
      _count: {
        select: {
          bids: true,
          disputes: true,
        },
      },
      progressUpdates: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: {
          id: true,
          progressPercent: true,
          milestoneStatus: true,
          createdAt: true,
        },
      },
      subtasks: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      },
    },
  });
}

async function updateTaskStatus(id, status) {
  return prisma.task.update({
    where: { id },
    data: { status },
  });
}

async function updateTask(id, data) {
  return prisma.task.update({
    where: { id },
    data,
  });
}

async function markTasksOverdue(taskIds, now) {
  if (!taskIds.length) return { newlyNotified: [], marked: [] };
  const where = {
    id: { in: taskIds },
    isDeleted: false,
    isOverdue: false,
    dueDate: { lt: now },
    status: { in: ['OPEN', 'BIDDING', 'ASSIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED'] },
  };
  const newlyNotified = await prisma.task.updateManyAndReturn({
    where: { ...where, overdueNotifiedAt: null },
    data: { isOverdue: true, overdueNotifiedAt: now },
  });
  const previouslyNotified = await prisma.task.updateManyAndReturn({
    where: { ...where, overdueNotifiedAt: { not: null } },
    data: { isOverdue: true },
  });
  return { newlyNotified, marked: [...newlyNotified, ...previouslyNotified] };
}

async function getTaskOverdueStates(taskIds) {
  return prisma.task.findMany({
    where: { id: { in: taskIds } },
    select: { id: true, isOverdue: true, overdueNotifiedAt: true },
  });
}

async function saveTaskForUser(userId, taskId) {
  return prisma.savedTask.upsert({
    where: {
      userId_taskId: { userId, taskId },
    },
    update: {},
    create: {
      userId,
      taskId,
    },
    include: {
      task: {
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              profilePhotoUrl: true,
            },
          },
        },
      },
    },
  });
}

async function unsaveTaskForUser(userId, taskId) {
  const result = await prisma.savedTask.deleteMany({
    where: {
      userId,
      taskId,
    },
  });

  return result.count;
}

async function listSavedTasksForUser(userId) {
  return prisma.savedTask.findMany({
    where: { userId },
    include: {
      task: {
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              profilePhotoUrl: true,
            },
          },
          assignedProvider: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

// --- Expired tasks ------------------------------------------------------------

/** Open tasks past their deadline with nobody assigned (plus their pending bids). */
async function listExpirableTasks(now) {
  return prisma.task.findMany({
    where: {
      isDeleted: false,
      assignedProviderId: null,
      status: { in: ['OPEN', 'BIDDING'] },
      dueDate: { lt: now },
    },
    select: {
      id: true, title: true, status: true, createdById: true, dueDate: true, biddingEndsAt: true,
      bids: { where: { status: 'PENDING' }, select: { id: true, providerId: true } },
    },
  });
}

/** Moves one task to EXPIRED and closes its pending bids. Returns false if someone else got there first. */
async function expireTask(taskId, now) {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.task.updateMany({
      where: { id: taskId, isDeleted: false, assignedProviderId: null, status: { in: ['OPEN', 'BIDDING'] } },
      data: { status: 'EXPIRED', expiredAt: now },
    });
    if (!claimed.count) return false;
    await tx.bid.updateMany({ where: { taskId, status: 'PENDING' }, data: { status: 'REJECTED' } });
    return true;
  });
}

/** Puts an EXPIRED task back on the market with the edited fields. */
async function repostTask(taskId, data) {
  const result = await prisma.task.updateMany({
    where: { id: taskId, status: 'EXPIRED', isDeleted: false },
    data: {
      ...data,
      status: 'OPEN',
      expiredAt: null,
      assignReminderStage: 0,
      isOverdue: false,
      overdueNotifiedAt: null,
      biddingStartedAt: null,
      biddingEndsAt: null,
    },
  });
  return result.count > 0;
}

/**
 * Deletes an EXPIRED task and everything that only belongs to it. Refuses when
 * money, disputes or ratings are attached (an expired task never has them).
 */
async function deleteTaskPermanently(taskId) {
  return prisma.$transaction(async (tx) => {
    const [payments, disputes, reviews, ratings] = await Promise.all([
      tx.paymentTransaction.count({ where: { taskId } }),
      tx.dispute.count({ where: { taskId } }),
      tx.review.count({ where: { taskId } }),
      tx.rating.count({ where: { taskId } }),
    ]);
    if (payments || disputes || reviews || ratings) {
      throw Object.assign(new Error('This task has payments, disputes or ratings and cannot be deleted'), { statusCode: 409 });
    }
    await tx.savedTask.deleteMany({ where: { taskId } });
    await tx.bid.deleteMany({ where: { taskId } });
    await tx.taskProgressUpdate.deleteMany({ where: { taskId } });
    await tx.taskSubtask.deleteMany({ where: { taskId } });
    await tx.taskActivityLog.deleteMany({ where: { taskId } });
    await tx.trackingLog.deleteMany({ where: { taskId } });
    await tx.aiInsight.deleteMany({ where: { taskId } });
    await tx.notification.deleteMany({ where: { taskId } });
    await tx.taskLocationVerification.deleteMany({ where: { taskId } });
    await tx.supportTicket.updateMany({ where: { taskId }, data: { taskId: null } });
    const deleted = await tx.task.deleteMany({ where: { id: taskId, status: 'EXPIRED' } });
    return deleted.count > 0;
  });
}

async function listTasksByRequester(userId) {
  return prisma.task.findMany({
    where: { createdById: userId, isDeleted: false },
    include: {
      assignedProvider: { select: providerSelect },
      _count: {
        select: {
          bids: true,
          disputes: true,
        },
      },
      progressUpdates: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: {
          id: true,
          progressPercent: true,
          milestoneStatus: true,
          createdAt: true,
        },
      },
      subtasks: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function listAssignedTasksForProvider(providerId) {
  return prisma.task.findMany({
    where: { assignedProviderId: providerId, isDeleted: false },
    include: {
      createdBy: { select: requesterSelect },
      _count: {
        select: {
          bids: true,
          disputes: true,
        },
      },
      progressUpdates: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: {
          id: true,
          progressPercent: true,
          milestoneStatus: true,
          createdAt: true,
        },
      },
      subtasks: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

/** Tasks reported done before `cutoff`, still unconfirmed, escrow held and no open dispute. */
async function listTasksDueForAutoRelease(cutoff) {
  return prisma.task.findMany({
    where: {
      status: 'PENDING_CONFIRMATION',
      escrowStatus: 'HELD',
      isDeleted: false,
      activityLogs: { some: { action: 'PROGRESS_MARKED_COMPLETED', createdAt: { lte: cutoff } } },
      disputes: { none: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } },
    },
    select: { id: true },
  });
}

async function listProgressUpdatesForTask(taskId) {
  return prisma.taskProgressUpdate.findMany({
    where: { taskId },
    include: {
      provider: { select: providerSelect },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function createTaskProgressUpdate(data) {
  return prisma.taskProgressUpdate.create({
    data,
    include: {
      provider: { select: providerSelect },
    },
  });
}

async function countProgressUpdatesForTask(taskId) {
  return prisma.taskProgressUpdate.count({
    where: { taskId },
  });
}

async function createSubtasksForTask(taskId, subtasks) {
  if (!Array.isArray(subtasks) || subtasks.length === 0) return;
  await prisma.taskSubtask.createMany({
    data: subtasks.map((item) => ({
      taskId,
      title: item.title,
      order: item.order,
      progressPercent: item.progressPercent,
      status: item.status || 'PENDING',
    })),
  });
}

async function listSubtasksForTask(taskId) {
  return prisma.taskSubtask.findMany({
    where: { taskId },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
  });
}

async function updateSubtaskStatus(taskId, subtaskId, status) {
  return prisma.taskSubtask.updateMany({
    where: {
      id: subtaskId,
      taskId,
    },
    data: { status },
  });
}

async function getSubtaskById(taskId, subtaskId) {
  return prisma.taskSubtask.findFirst({
    where: {
      id: subtaskId,
      taskId,
    },
  });
}

async function assignProviderFromBid(taskId, bidId) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.task.findUnique({ where: { id: taskId } });
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = 404;
      throw err;
    }

    const bid = await tx.bid.findUnique({ where: { id: bidId } });
    if (!bid || bid.taskId !== taskId) {
      const err = new Error('Bid not found for this task');
      err.statusCode = 404;
      throw err;
    }

    const claimed = await tx.task.updateMany({
      where: { id: taskId, isDeleted: false, status: { in: ['OPEN', 'BIDDING'] }, assignedProviderId: null },
      data: {
        assignedProviderId: bid.providerId,
        status: 'ASSIGNED',
        biddingEndsAt: new Date(),
        escrowStatus: 'PENDING_DEPOSIT',
        paymentStatus: 'ESCROW_PENDING',
        escrowAmount: bid.price,
        escrowHeldAt: null,
        escrowReleasedAt: null,
        scheduledStartAt: bid.proposedStartAt || null,
        estimatedHours: bid.estimatedHours ?? task.estimatedHours ?? null,
      },
    });
    if (!claimed.count) {
      const err = new Error('Task is no longer available for assignment');
      err.statusCode = 409;
      throw err;
    }

    const acceptedBid = await tx.bid.update({
      where: { id: bidId },
      data: { status: 'ACCEPTED' },
    });

    await tx.bid.updateMany({
      where: {
        taskId,
        id: { not: bidId },
      },
      data: { status: 'REJECTED' },
    });

    return acceptedBid;
  });
}

async function listExpiredBiddingTasks(now) {
  return prisma.task.findMany({
    where: {
      isDeleted: false,
      status: 'BIDDING',
      assignedProviderId: null,
      biddingEndsAt: {
        not: null,
        lte: now,
      },
    },
    include: {
      bids: {
        where: { status: 'PENDING' },
        include: {
          provider: {
            select: {
              id: true,
              rating: true,
            },
          },
        },
        orderBy: [{ price: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
}

async function getProviderRatingStats(providerIds) {
  if (!providerIds.length) return [];
  return prisma.rating.groupBy({
    by: ['toUserId'],
    where: {
      toUserId: { in: providerIds },
    },
    _avg: {
      rating: true,
    },
    _count: {
      rating: true,
    },
  });
}

async function autoAssignProviderFromBid(taskId, bidId) {
  try {
    return await prisma.$transaction(async (tx) => {
    const task = await tx.task.findUnique({ where: { id: taskId } });
    if (!task) return null;
    if (task.assignedProviderId || task.status !== 'BIDDING' || !task.biddingEndsAt || task.biddingEndsAt > new Date()) return null;

    const bid = await tx.bid.findUnique({ where: { id: bidId } });
    if (!bid || bid.taskId !== taskId || bid.status !== 'PENDING') return null;

    const claimed = await tx.task.updateMany({
      where: {
        id: taskId, isDeleted: false, status: 'BIDDING', assignedProviderId: null,
        biddingEndsAt: { lte: new Date() },
      },
      data: {
        assignedProviderId: bid.providerId,
        status: 'ASSIGNED',
        biddingEndsAt: new Date(),
        escrowStatus: 'PENDING_DEPOSIT',
        paymentStatus: 'ESCROW_PENDING',
        escrowAmount: bid.price,
        escrowHeldAt: null,
        escrowReleasedAt: null,
        scheduledStartAt: bid.proposedStartAt || null,
        estimatedHours: bid.estimatedHours ?? task.estimatedHours ?? null,
      },
    });
    if (!claimed.count) return null;

    const acceptedBid = await tx.bid.update({
      where: { id: bidId, taskId, status: 'PENDING' },
      data: { status: 'ACCEPTED' },
    });

    await tx.bid.updateMany({
      where: {
        taskId,
        id: { not: bidId },
        status: 'PENDING',
      },
      data: { status: 'REJECTED' },
    });

    return acceptedBid;
    });
  } catch (error) {
    if (error.code === 'P2025') return null;
    throw error;
  }
}

async function listPaymentTransactionsForTask(taskId) {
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

async function getLatestSuccessfulEscrowDeposit(taskId) {
  return prisma.paymentTransaction.findFirst({
    where: {
      taskId,
      type: 'ESCROW_DEPOSIT',
      status: 'SUCCESS',
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function createDispute(data) {
  return prisma.dispute.create({
    data,
    include: {
      openedBy: { select: activityActorSelect },
      resolvedBy: { select: activityActorSelect },
    },
  });
}

async function listDisputesForTask(taskId) {
  return prisma.dispute.findMany({
    where: { taskId },
    include: {
      openedBy: { select: activityActorSelect },
      resolvedBy: { select: activityActorSelect },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function listAllDisputes() {
  return prisma.dispute.findMany({
    include: {
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          escrowStatus: true,
          paymentStatus: true,
          escrowAmount: true,
          createdById: true,
          assignedProviderId: true,
          createdBy: { select: { id: true, name: true, warningCount: true } },
          assignedProvider: { select: { id: true, name: true, warningCount: true } },
        },
      },
      openedBy: { select: activityActorSelect },
      resolvedBy: { select: activityActorSelect },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function findDisputeById(disputeId) {
  return prisma.dispute.findUnique({
    where: { id: disputeId },
    include: {
      task: true,
      openedBy: { select: activityActorSelect },
      resolvedBy: { select: activityActorSelect },
    },
  });
}

async function updateDispute(disputeId, data) {
  return prisma.dispute.update({
    where: { id: disputeId },
    data,
    include: {
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          escrowStatus: true,
          paymentStatus: true,
        },
      },
      openedBy: { select: activityActorSelect },
      resolvedBy: { select: activityActorSelect },
    },
  });
}

async function createTaskActivity(data) {
  return prisma.taskActivityLog.create({
    data,
    include: {
      actor: { select: activityActorSelect },
    },
  });
}

async function listTaskActivity(taskId, limit = 100) {
  return prisma.taskActivityLog.findMany({
    where: { taskId },
    include: {
      actor: { select: activityActorSelect },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
}

const scheduleSelect = {
  id: true, title: true, status: true, category: true, location: true, dueDate: true,
  estimatedHours: true, scheduledStartAt: true, siteLatitude: true, siteLongitude: true, locationId: true,
};

/** Jobs the provider has committed to and not finished: the slots their schedule is built from. */
async function listProviderCommittedTasks(providerId) {
  return prisma.task.findMany({
    where: { assignedProviderId: providerId, isDeleted: false, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
    select: scheduleSelect,
    orderBy: [{ scheduledStartAt: 'asc' }, { dueDate: 'asc' }],
  });
}

/** Another task this provider is actively working on (IN_PROGRESS), if any. */
async function findOtherTaskInProgress(providerId, excludeTaskId) {
  return prisma.task.findFirst({
    where: { assignedProviderId: providerId, isDeleted: false, status: 'IN_PROGRESS', id: { not: Number(excludeTaskId) } },
    select: { id: true, title: true },
  });
}

/** How many times the provider dropped an assigned job since `since`. */
async function countProviderCancellations(providerId, since) {
  return prisma.taskActivityLog.count({
    where: { actorId: providerId, action: 'PROVIDER_CANCELLED', createdAt: { gte: since } },
  });
}

/** The requester's tasks that expired with bids waiting since `since` (other than `excludeTaskId`). */
async function countRecentExpiredWithBids(requesterId, since, excludeTaskId) {
  return prisma.taskActivityLog.count({
    where: {
      action: 'TASK_EXPIRED',
      createdAt: { gte: since },
      taskId: { not: Number(excludeTaskId) },
      task: { createdById: requesterId },
      metadata: { path: ['bidCount'], gt: 0 },
    },
  });
}

/**
 * Account facts the AI fraud score uses (phase 3): account age, active warnings, how many
 * other tasks the requester posted in 24 h, and how many other tasks in 30 days carry the
 * exact same description (copied scam text). Short descriptions are not compared.
 */
async function getRequesterRiskSignals(userId, { description, excludeTaskId } = {}) {
  const now = Date.now();
  const notThis = excludeTaskId ? { id: { not: Number(excludeTaskId) } } : {};
  const text = String(description || '').trim();
  const [user, recentTaskCount24h, duplicateDescriptionCount] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, warningCount: true } }),
    prisma.task.count({ where: { createdById: userId, createdAt: { gte: new Date(now - 24 * 3600000) }, ...notThis } }),
    text.length >= 20
      ? prisma.task.count({
        where: { description: { equals: text, mode: 'insensitive' }, createdAt: { gte: new Date(now - 30 * 24 * 3600000) }, ...notThis },
      })
      : 0,
  ]);
  if (!user) return null;
  return {
    accountAgeDays: Math.round(((now - new Date(user.createdAt).getTime()) / 86400000) * 100) / 100,
    activeWarnings: user.warningCount || 0,
    recentTaskCount24h,
    duplicateDescriptionCount,
  };
}

/** Unassigned tasks with pending bids whose deadline falls within `horizon`, not yet reminded at the last stage. */
async function listTasksNeedingAssignReminder(now, horizon) {
  return prisma.task.findMany({
    where: {
      isDeleted: false,
      assignedProviderId: null,
      status: { in: ['OPEN', 'BIDDING'] },
      dueDate: { gt: now, lte: horizon },
      assignReminderStage: { lt: 2 },
      bids: { some: { status: 'PENDING' } },
    },
    select: {
      id: true, title: true, createdById: true, dueDate: true, assignReminderStage: true,
      _count: { select: { bids: { where: { status: 'PENDING' } } } },
    },
  });
}

/** Moves the reminder counter forward once; false when another run already did. */
async function advanceAssignReminderStage(taskId, fromStage, toStage) {
  const result = await prisma.task.updateMany({
    where: { id: taskId, assignReminderStage: fromStage },
    data: { assignReminderStage: toStage },
  });
  return result.count > 0;
}

/**
 * Provider dropped the job before starting: the task goes back on the market with the
 * other bids reopened. The cancelling provider's bid is withdrawn so they cannot be picked again.
 */
async function reopenTaskAfterProviderCancel(taskId, providerId, reason) {
  return prisma.$transaction(async (tx) => {
    const otherBids = await tx.bid.count({ where: { taskId, providerId: { not: providerId }, status: 'REJECTED' } });
    const claimed = await tx.task.updateMany({
      where: { id: taskId, isDeleted: false, assignedProviderId: providerId, status: 'ASSIGNED' },
      data: {
        status: otherBids ? 'BIDDING' : 'OPEN',
        assignedProviderId: null,
        scheduledStartAt: null,
        escrowStatus: 'NONE',
        paymentStatus: 'UNPAID',
        escrowAmount: null,
        escrowHeldAt: null,
        escrowReleasedAt: null,
        biddingStartedAt: otherBids ? new Date() : null,
        biddingEndsAt: null,
        assignReminderStage: 0,
        cancellationReason: reason,
      },
    });
    if (!claimed.count) return null;
    await tx.bid.updateMany({ where: { taskId, providerId }, data: { status: 'WITHDRAWN' } });
    await tx.bid.updateMany({ where: { taskId, providerId: { not: providerId }, status: 'REJECTED' }, data: { status: 'PENDING' } });
    return tx.task.findUnique({ where: { id: taskId } });
  });
}

module.exports = {
  listProviderCommittedTasks,
  findOtherTaskInProgress,
  countProviderCancellations,
  countRecentExpiredWithBids,
  getRequesterRiskSignals,
  listTasksNeedingAssignReminder,
  advanceAssignReminderStage,
  reopenTaskAfterProviderCancel,
  createTask,
  listTasksDueForAutoRelease,
  listTasks,
  getProviderProfileByUserId,
  getUserHomeAddress,
  listExpirableTasks,
  expireTask,
  repostTask,
  deleteTaskPermanently,
  getTaskById,
  updateTaskStatus,
  updateTask,
  markTasksOverdue,
  getTaskOverdueStates,
  saveTaskForUser,
  unsaveTaskForUser,
  listSavedTasksForUser,
  listTasksByRequester,
  listAssignedTasksForProvider,
  listProgressUpdatesForTask,
  createTaskProgressUpdate,
  countProgressUpdatesForTask,
  createSubtasksForTask,
  listSubtasksForTask,
  updateSubtaskStatus,
  getSubtaskById,
  assignProviderFromBid,
  listExpiredBiddingTasks,
  getProviderRatingStats,
  autoAssignProviderFromBid,
  listPaymentTransactionsForTask,
  getLatestSuccessfulEscrowDeposit,
  createDispute,
  listDisputesForTask,
  listAllDisputes,
  findDisputeById,
  updateDispute,
  createTaskActivity,
  listTaskActivity,
};
