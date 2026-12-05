const taskRepository = require('./repository');
const notificationRepository = require('../notifications/repository');
const paymentService = require('../payments/service');
const trackingService = require('../tracking/service');
const { assessTaskRisk } = require('./riskEvaluator');
const { generateSuggestedSubtasks } = require('./subtaskTemplates');
const { verifyAddress } = require('../geocoding/service');
const { getWard, resolveWard, formatWardLocation } = require('../../shared/administrativeUnits');
const nearby = require('./nearby');
const expiry = require('./expiry');
const schedule = require('./schedule');
const warnings = require('../users/warnings');
const { planDisputeSettlement, describePlan } = require('./disputeSettlement');

const GLOBAL_MAX_BIDS = 100;
// Statuses that appear when browsing tasks (open for bids).
const BROWSABLE_STATUSES = ['OPEN', 'BIDDING'];
const DEFAULT_MAX_BIDS = 30;
const BIDDING_WINDOW_HOURS = 24;
/** Hours after the provider reports the job done before payment is released without the requester. */
const AUTO_RELEASE_HOURS = 24;
/**
 * Why a provider may drop an assigned job. The first three are the requester's side
 * (the provider is not penalised); the rest are the provider's own.
 */
const PROVIDER_CANCEL_REASONS = Object.freeze({
  REQUESTER_UNREACHABLE: { label: 'Requester cannot be reached', providerFault: false },
  SCOPE_CHANGED: { label: 'The job is different from the description', providerFault: false },
  UNSAFE_SITE: { label: 'The site is unsafe', providerFault: false },
  PERSONAL_EMERGENCY: { label: 'Personal emergency', providerFault: true },
  SCHEDULE_CONFLICT: { label: 'Schedule conflict', providerFault: true },
  OTHER: { label: 'Other reason', providerFault: true },
});
/** A provider-fault cancellation this close to the planned start (or the deadline) costs a warning. */
const LATE_CANCEL_HOURS = 24;
/** The third provider-fault cancellation within this many days costs a warning even when early. */
const CANCEL_WINDOW_DAYS = 30;
const CANCEL_FREE_LIMIT = 2;
let autoAssignRunning = false;
let lastAutoAssignRunAt = 0;
const TASK_PRIORITY_ORDER = {
  OPEN: 1,
  BIDDING: 2,
  ASSIGNED: 3,
  IN_PROGRESS: 4,
  PENDING_CONFIRMATION: 5,
  DISPUTED: 6,
  COMPLETED: 7,
  AWAITING_PAYMENT: 8,
  PAID: 9,
  CANCELLED: 10,
  PENDING: 11,
};

const SPECIALTY_CATEGORY_KEYWORDS = {
  ELECTRICIAN: ['HOME_REPAIR', 'IT_SUPPORT'],
  CLEANING: ['CLEANING'],
  DELIVERY: ['DELIVERY'],
  'HOME REPAIR': ['HOME_REPAIR'],
  MOVING: ['MOVING'],
  'TECH SUPPORT': ['IT_SUPPORT'],
  IT_SUPPORT: ['IT_SUPPORT'],
};

function normalizeRole(role) {
  return String(role || '').toUpperCase();
}

function canViewRisk(user) {
  return ['PROVIDER', 'ADMIN'].includes(normalizeRole(user?.role));
}

function toPublicTask(task, viewer) {
  if (!task) return task;
  const {
    siteAddress: _siteAddress,
    siteLatitude: _siteLatitude,
    siteLongitude: _siteLongitude,
    siteVersion: _siteVersion,
    addressDetail: _addressDetail,
    trackingLogs: _trackingLogs,
    locationVerifications: _locationVerifications,
    ...safe
  } = task;
  // Public location is the ward and city only, built from the ward id so an old
  // free-text location (which may hold a precise address) is never shown.
  const ward = getWard(task.locationId);
  const location = formatWardLocation(ward) || 'Location not provided';
  if (!canViewRisk(viewer)) {
    delete safe.isSuspicious;
    delete safe.suspiciousReason;
    delete safe.riskLevel;
  }
  return { ...safe, location, cityId: ward?.cityId ?? null };
}

function isRequesterRole(role) {
  const normalized = normalizeRole(role);
  return normalized === 'REQUESTER' || normalized === 'CLIENT';
}

function isAdminRole(role) {
  return normalizeRole(role) === 'ADMIN';
}

function validateImageUrls(imageUrls) {
  if (!imageUrls) return;
  if (!Array.isArray(imageUrls)) {
    const err = new Error('imageUrls must be an array');
    err.statusCode = 400;
    throw err;
  }
  if (imageUrls.length > 3) {
    const err = new Error('Max 3 images per task');
    err.statusCode = 400;
    throw err;
  }
  for (const url of imageUrls) {
    try {
      const parsed = new URL(url);
      if (!parsed.protocol.startsWith('http')) {
        throw new Error('Invalid URL');
      }
    } catch (_error) {
      const err = new Error('Invalid image URL');
      err.statusCode = 400;
      throw err;
    }
  }
}

function parseDueDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    const err = new Error('Invalid due date');
    err.statusCode = 400;
    throw err;
  }
  if (parsed.getTime() < Date.now()) {
    const err = new Error('Due date cannot be in the past');
    err.statusCode = 400;
    throw err;
  }
  return parsed;
}

function isTaskActiveForOverdue(status) {
  return ['OPEN', 'BIDDING', 'ASSIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED'].includes(status);
}

function computeProgressPercent(task, updates, subtasks) {
  if (Array.isArray(subtasks) && subtasks.length > 0) {
    const doneCount = subtasks.filter((item) => item.status === 'DONE').length;
    return Math.round((doneCount / subtasks.length) * 100);
  }

  const latest = updates[0];
  if (latest) return latest.progressPercent;
  if (['COMPLETED', 'AWAITING_PAYMENT', 'PAID'].includes(task.status)) {
    return 100;
  }
  if (task.status === 'PENDING_CONFIRMATION') {
    return 100;
  }
  if (task.status === 'IN_PROGRESS') {
    return 50;
  }
  return 0;
}

function parseMaxBids(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return DEFAULT_MAX_BIDS;
  }
  const value = Number(rawValue);
  if (!Number.isInteger(value) || value < 1 || value > GLOBAL_MAX_BIDS) {
    const err = new Error(`maxBids must be an integer between 1 and ${GLOBAL_MAX_BIDS}`);
    err.statusCode = 400;
    throw err;
  }
  return value;
}

function parseTaskTimestamp(value, fallback = 0) {
  if (!value) return fallback;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? fallback : parsed;
}

function computeTaskPriority(task) {
  if (task?.isOverdue) {
    // Overdue tasks should stay near the bottom even if status is otherwise active.
    return 6.5;
  }
  return TASK_PRIORITY_ORDER[String(task?.status || '').toUpperCase()] || 50;
}

function compareTasksForBrowse(a, b) {
  const priorityDiff = computeTaskPriority(a) - computeTaskPriority(b);
  if (priorityDiff !== 0) {
    return priorityDiff;
  }

  const statusA = String(a?.status || '').toUpperCase();
  const statusB = String(b?.status || '').toUpperCase();
  const isOpportunityA = statusA === 'OPEN' || statusA === 'BIDDING';
  const isOpportunityB = statusB === 'OPEN' || statusB === 'BIDDING';

  if (isOpportunityA && isOpportunityB) {
    // Secondary sort for opportunities: due date sooner first, then newest.
    const dueA = parseTaskTimestamp(a?.dueDate || a?.deadline, Number.POSITIVE_INFINITY);
    const dueB = parseTaskTimestamp(b?.dueDate || b?.deadline, Number.POSITIVE_INFINITY);
    if (dueA !== dueB) {
      return dueA - dueB;
    }
  }

  const createdA = parseTaskTimestamp(a?.createdAt, 0);
  const createdB = parseTaskTimestamp(b?.createdAt, 0);
  if (createdA !== createdB) {
    return createdB - createdA;
  }

  return Number(b?.id || 0) - Number(a?.id || 0);
}

function assertRequesterRole(user) {
  if (!isRequesterRole(user?.role)) {
    const err = new Error('Only requesters can perform this action');
    err.statusCode = 403;
    throw err;
  }
}

function assertProviderRole(user) {
  if (normalizeRole(user?.role) !== 'PROVIDER') {
    const err = new Error('Only providers can perform this action');
    err.statusCode = 403;
    throw err;
  }
}

/** Why a task is suggested to this provider, in the order the ranking weighs them. */
function buildSuggestionReasons({ task, currentUser, specialtyScore, km }) {
  const reasons = [];
  if (task.assignedProviderId && task.assignedProviderId === currentUser?.id) reasons.push('Assigned to you');
  if (specialtyScore > 0) reasons.push('Matches your specialty');
  if (km != null) {
    if (km < 1) reasons.push('Under 1 km from you');
    else if (km <= 5) reasons.push(`Close to you (about ${nearby.displayDistanceKm(km)} km)`);
  }
  if (reasons.length === 0) {
    const status = String(task.status || '').toUpperCase();
    reasons.push(status === 'BIDDING' ? 'Taking bids now' : 'Open for bids');
  }
  return reasons;
}

function scoreSpecialtyMatch(taskCategory, specialties) {
  const normalizedTaskCategory = String(taskCategory || '').toUpperCase();
  const normalizedSpecialties = (Array.isArray(specialties) ? specialties : [])
    .map((item) => String(item || '').trim().toUpperCase())
    .filter(Boolean);

  for (const specialty of normalizedSpecialties) {
    const mappedCategories = SPECIALTY_CATEGORY_KEYWORDS[specialty] || SPECIALTY_CATEGORY_KEYWORDS[specialty.replace(/_/g, ' ')] || [];
    if (mappedCategories.includes(normalizedTaskCategory)) {
      return 100;
    }
    if (specialty.includes(normalizedTaskCategory)) {
      return 80;
    }
  }
  return 0;
}


function scoreStatusPriority(task) {
  const status = String(task?.status || '').toUpperCase();
  if (status === 'OPEN') return 20;
  if (status === 'BIDDING') return 16;
  if (status === 'ASSIGNED') return 6;
  if (status === 'IN_PROGRESS') return 3;
  return 0;
}

function assertAdminRole(user) {
  if (!isAdminRole(user?.role)) {
    const err = new Error('Only admins can perform this action');
    err.statusCode = 403;
    throw err;
  }
}

function canAccessTaskProgress(task, currentUser) {
  return (
    task.createdById === currentUser.id ||
    (task.assignedProviderId != null && task.assignedProviderId === currentUser.id) ||
    isAdminRole(currentUser.role)
  );
}

async function logActivity(taskId, actorId, action, message, metadata) {
  await taskRepository.createTaskActivity({
    taskId,
    actorId: actorId || null,
    action,
    message,
    metadata: metadata || null,
  });
}

async function notifyTaskParties(task, notificationData) {
  const recipients = new Set();
  if (task.createdById) recipients.add(task.createdById);
  if (task.assignedProviderId) recipients.add(task.assignedProviderId);

  const senderId = notificationData.senderId || null;
  for (const recipientId of recipients) {
    if (senderId && recipientId === senderId) {
      continue;
    }
    await notificationRepository.createNotification({
      recipientId,
      senderId,
      taskId: task.id,
      message: notificationData.message,
    });
  }
}

async function ensureOverdueState(task) {
  return (await hydrateTaskListWithOverdue([task]))[0];
}

async function hydrateTaskWithOverdue(task) {
  if (!task) return task;
  return ensureOverdueState(task);
}

async function hydrateTaskListWithOverdue(tasks) {
  const now = new Date();
  const candidates = tasks.filter((task) => task?.id && task.dueDate && !task.isOverdue &&
    now.getTime() > new Date(task.dueDate).getTime() && isTaskActiveForOverdue(task.status));
  if (!candidates.length) return tasks;

  const { newlyNotified, marked } = await taskRepository.markTasksOverdue(candidates.map((task) => task.id), now);
  const claimedById = new Map(newlyNotified.map((task) => [task.id, task]));
  const markedById = new Map(marked.map((task) => [task.id, task]));
  const missedIds = candidates.filter((task) => !markedById.has(task.id)).map((task) => task.id);
  if (missedIds.length) {
    const currentStates = await taskRepository.getTaskOverdueStates(missedIds);
    for (const state of currentStates) {
      if (state.isOverdue) markedById.set(state.id, state);
    }
  }
  for (const task of candidates) {
    const updated = claimedById.get(task.id);
    if (!updated) continue;
    await notifyTaskParties(updated, {
      message: `Task "${task.title}" is overdue. Please update progress or open a dispute if needed.`,
    });
    await logActivity(task.id, null, 'OVERDUE_TRIGGERED', `Task became overdue at ${now.toISOString()}.`, {
      dueDate: task.dueDate,
    });
  }

  return tasks.map((task) => markedById.has(task.id)
    ? { ...task, isOverdue: true, overdueNotifiedAt: markedById.get(task.id).overdueNotifiedAt }
    : task);
}

function buildProviderTrustMap(ratingStats) {
  const trustMap = new Map();
  for (const stat of ratingStats) {
    trustMap.set(stat.toUserId, {
      averageRating: Number(stat?._avg?.rating || 0),
      reviewCount: Number(stat?._count?.rating || 0),
    });
  }
  return trustMap;
}

function pickBestBidWithTrust(bids, providerTrustMap) {
  if (!Array.isArray(bids) || bids.length === 0) return null;
  const sortedByPrice = [...bids].sort((a, b) => a.price - b.price);
  const lowestPrice = sortedByPrice[0].price;
  const closeBand = sortedByPrice.filter((bid) => bid.price <= lowestPrice + 50000);

  const ranked = closeBand.sort((a, b) => {
    const trustA = providerTrustMap.get(a.providerId) || { averageRating: Number(a?.provider?.rating || 0), reviewCount: 0 };
    const trustB = providerTrustMap.get(b.providerId) || { averageRating: Number(b?.provider?.rating || 0), reviewCount: 0 };

    if (a.price !== b.price) return a.price - b.price;
    if (trustB.averageRating !== trustA.averageRating) return trustB.averageRating - trustA.averageRating;
    if (trustB.reviewCount !== trustA.reviewCount) return trustB.reviewCount - trustA.reviewCount;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

  return ranked[0] || sortedByPrice[0];
}

async function autoAssignExpiredBiddingTasks() {
  const nowTs = Date.now();
  if (autoAssignRunning) return;
  if (nowTs - lastAutoAssignRunAt < 30000) return;

  autoAssignRunning = true;
  lastAutoAssignRunAt = nowTs;

  try {
  const expiredTasks = await taskRepository.listExpiredBiddingTasks(new Date());
  if (!expiredTasks.length) return;

  const allProviderIds = Array.from(
    new Set(expiredTasks.flatMap((task) => task.bids.map((bid) => bid.providerId)))
  );
  const ratingStats = await taskRepository.getProviderRatingStats(allProviderIds);
  const trustMap = buildProviderTrustMap(ratingStats);

  for (let i = 0; i < expiredTasks.length; i += 4) {
    const results = await Promise.allSettled(expiredTasks.slice(i, i + 4).map(async (task) => {
      const freeBids = [];
      for (const bid of task.bids) {
        if (!(await schedule.conflictsForAssignment(task, bid)).length) freeBids.push(bid);
      }
      const bestBid = pickBestBidWithTrust(freeBids, trustMap);
      if (!bestBid) return;

      const acceptedBid = await taskRepository.autoAssignProviderFromBid(task.id, bestBid.id);
      if (!acceptedBid) return;

      await notificationRepository.createNotification({
        recipientId: acceptedBid.providerId,
        senderId: null,
        taskId: task.id,
        message: `Your bid was auto-selected after bidding deadline for task "${task.title}".`,
      });
      await notificationRepository.createNotification({
        recipientId: task.createdById,
        senderId: acceptedBid.providerId,
        taskId: task.id,
        message: `Task "${task.title}" was auto-assigned after 24h bidding window. Please deposit escrow to start work.`,
      });
      await logActivity(task.id, null, 'AUTO_ASSIGNED_AFTER_BIDDING_WINDOW', 'System auto-assigned provider after 24h bidding window.', {
        bidId: acceptedBid.id,
        providerId: acceptedBid.providerId,
        selectedBidPrice: acceptedBid.price,
        ranking: 'lowest-bid first, then higher rating/review-count as tie-break in close bids',
      });
    }));
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
  } finally {
    autoAssignRunning = false;
  }
}

function triggerAutoAssignExpiredBiddingTasks() {
  autoAssignExpiredBiddingTasks().catch(() => {
    // Background best-effort routine: never block user-facing requests.
  });
}

async function getTaskById(id) {
  if (!require('../../database/taskTransaction').inTaskTransaction()) triggerAutoAssignExpiredBiddingTasks();
  const task = await taskRepository.getTaskById(id);
  if (!task) {
    const err = new Error('Task not found');
    err.statusCode = 404;
    throw err;
  }
  const hydratedTask = require('../../database/taskTransaction').inTaskTransaction() ? task : await hydrateTaskWithOverdue(task);
  const bidCount = hydratedTask?._count?.bids || 0;
  const taskMaxBids = Math.min(Number(hydratedTask?.maxBids || DEFAULT_MAX_BIDS), GLOBAL_MAX_BIDS);
  const biddingEndsAt = hydratedTask?.biddingEndsAt ? new Date(hydratedTask.biddingEndsAt) : null;
  const biddingOpenByTime = !biddingEndsAt || Date.now() <= biddingEndsAt.getTime();
  return {
    ...hydratedTask,
    bidCount,
    maxBids: taskMaxBids,
    isBiddingClosed:
      !biddingOpenByTime ||
      hydratedTask.status === 'ASSIGNED' ||
      bidCount >= taskMaxBids ||
      bidCount >= GLOBAL_MAX_BIDS,
    biddingWindowHours: BIDDING_WINDOW_HOURS,
  };
}

/** EXPIRED tasks are private to their requester (and admins). */
function assertCanSeeTask(task, viewer) {
  if (task.status !== 'EXPIRED') return;
  if (viewer && (viewer.id === task.createdById || isAdminRole(viewer.role))) return;
  throw Object.assign(new Error('Task not found'), { statusCode: 404 });
}

async function getPublicTaskById(id) {
  await expiry.runExpiry(logActivity);
  const task = await getTaskById(id);
  assertCanSeeTask(task, null);
  return toPublicTask(task);
}

async function getTaskForViewer(id, viewer) {
  await expiry.runExpiry(logActivity);
  await runAutoRelease();
  const task = await getTaskById(id);
  assertCanSeeTask(task, viewer);
  return toPublicTask(task, viewer);
}

function assertOwnExpiredTask(task, currentUser) {
  if (task.createdById !== currentUser?.id) {
    throw Object.assign(new Error('Only the requester who posted this task can change it'), { statusCode: 403 });
  }
  if (task.status !== 'EXPIRED') {
    throw Object.assign(new Error('Only expired tasks can be reposted or permanently deleted'), { statusCode: 409 });
  }
}

/** Tips for making an expired task attractive to providers before reposting it. */
async function getRepostSuggestions(id, currentUser) {
  assertRequesterRole(currentUser);
  const task = await getTaskById(id);
  assertOwnExpiredTask(task, currentUser);
  return {
    task: toPublicTask(task, currentUser),
    bidCount: Number(task._count?.bids || 0),
    suggestions: await expiry.buildRepostSuggestions(task, { bidCount: Number(task._count?.bids || 0) }),
  };
}

/** Edit an expired task and put it back on the market (status OPEN, new deadline). */
async function repostTask(id, payload, currentUser) {
  assertRequesterRole(currentUser);
  const task = await getTaskById(id);
  assertOwnExpiredTask(task, currentUser);
  validateImageUrls(payload.imageUrls);
  const dueDate = parseDueDate(payload.dueDate);
  if (!dueDate) throw Object.assign(new Error('Choose a new deadline in the future'), { statusCode: 400 });

  const next = {
    title: payload.title ?? task.title,
    description: payload.description ?? task.description,
    category: payload.category ?? task.category,
    budget: payload.budget ?? task.budget,
  };
  const risk = await assessTaskRisk(next, { userId: task.createdById, excludeTaskId: task.id, location: task.location });
  const updated = await taskRepository.repostTask(task.id, {
    ...next,
    dueDate,
    ...(payload.maxBids != null ? { maxBids: parseMaxBids(payload.maxBids) } : {}),
    ...(payload.imageUrls ? { imageUrls: payload.imageUrls } : {}),
    isSuspicious: risk.isSuspicious,
    suspiciousReason: risk.suspiciousReason,
    riskLevel: risk.riskLevel,
  });
  if (!updated) throw Object.assign(new Error('This task is no longer expired'), { statusCode: 409 });
  await logActivity(task.id, currentUser.id, 'TASK_REPOSTED', 'Requester edited and reposted the expired task.', {
    budget: next.budget,
    dueDate,
    riskLevel: risk.riskLevel,
    riskSource: risk.source,
    riskModelVersion: risk.modelVersion,
    riskSignals: risk.signals,
  });
  return toPublicTask(await getTaskById(task.id), currentUser);
}

/** Remove an expired task and its bids, subtasks and history from the database. */
async function deleteTaskPermanently(id, currentUser) {
  assertRequesterRole(currentUser);
  const task = await getTaskById(id);
  assertOwnExpiredTask(task, currentUser);
  const deleted = await taskRepository.deleteTaskPermanently(task.id);
  if (!deleted) throw Object.assign(new Error('This task is no longer expired'), { statusCode: 409 });
  return { id: task.id, deleted: true };
}

async function createTask(payload, currentUser) {
  assertRequesterRole(currentUser);
  validateImageUrls(payload.imageUrls);
  const ward = resolveWard(payload.wardId);
  const isApproximateLocation = Boolean(payload.isApproximateLocation);
  const addressDetail = String(payload.addressDetail || '').trim().slice(0, 100) || null;
  if (isApproximateLocation && !addressDetail) {
    // The hired provider needs the real place: the address details, or else the profile home address.
    const homeAddress = await taskRepository.getUserHomeAddress(currentUser.id);
    if (!homeAddress?.streetAddress || !homeAddress?.locationId) {
      throw Object.assign(
        new Error('The street address is a nearby spot, so write your exact address in Address details.'),
        { statusCode: 400, code: 'EXACT_ADDRESS_REQUIRED' }
      );
    }
  }
  const verifiedAddress = await verifyAddress({
    wardId: ward.id,
    streetName: payload.streetName || payload.siteAddress,
  });

  const dueDate = parseDueDate(payload.dueDate || payload.deadline);

  const risk = await assessTaskRisk({
    category: payload.category,
    budget: payload.budget,
    title: payload.title,
    description: payload.description,
  }, { userId: currentUser.id, location: ward.location });

  const createPayload = {
    title: payload.title,
    description: payload.description,
    category: payload.category,
    budget: payload.budget,
    maxBids: parseMaxBids(payload.maxBids),
    location: ward.location,
    locationId: ward.id,
    isApproximateLocation,
    addressDetail,
    siteAddress: verifiedAddress.address,
    siteLatitude: verifiedAddress.latitude,
    siteLongitude: verifiedAddress.longitude,
    imageUrls: payload.imageUrls || [],
    dueDate,
    estimatedHours: schedule.normalizeHours(payload.estimatedHours) ?? schedule.defaultHours(payload.category),
    createdById: currentUser.id,
    status: 'OPEN',
    isSuspicious: risk.isSuspicious,
    suspiciousReason: risk.suspiciousReason,
    riskLevel: risk.riskLevel,
  };

  const [task, suggestedSubtasks] = await Promise.all([
    taskRepository.createTask(createPayload),
    generateSuggestedSubtasks(payload.category, payload.title, payload.description),
  ]);
  await taskRepository.createSubtasksForTask(task.id, suggestedSubtasks);

  await logActivity(task.id, currentUser.id, 'TASK_CREATED', 'Requester posted a new task.', {
    title: task.title,
    budget: task.budget,
    dueDate,
    riskLevel: risk.riskLevel,
    isSuspicious: risk.isSuspicious,
    riskSource: risk.source,
    riskModelVersion: risk.modelVersion,
    riskSignals: risk.signals,
    maxBids: createPayload.maxBids,
    generatedSubtasks: suggestedSubtasks.length,
  });

  return toPublicTask(await getTaskById(task.id), currentUser);
}

async function listTasks(filters, viewer) {
  triggerAutoAssignExpiredBiddingTasks();
  await expiry.runExpiry(logActivity);
  // Browsing only shows tasks providers can still bid on. Assigned, in-progress,
  // finished, disputed, cancelled and expired tasks are reachable only by the
  // people involved (their own lists) and admins.
  const requestedStatus = String(filters?.status || '').toUpperCase();
  if (requestedStatus && !BROWSABLE_STATUSES.includes(requestedStatus)) return [];
  const tasks = await taskRepository.listTasks(filters);
  const hydratedTasks = await hydrateTaskListWithOverdue(tasks);
  const browseEligibleTasks = hydratedTasks.filter((task) => {
    const status = String(task?.status || '').toUpperCase();
    const isOverdueUnassigned = Boolean(task?.isOverdue) && !task?.assignedProviderId;
    return BROWSABLE_STATUSES.includes(status) && !task?.assignedProviderId && !isOverdueUnassigned;
  });
  return [...browseEligibleTasks].sort(compareTasksForBrowse).map((task) => toPublicTask(task, viewer));
}

async function updateTaskStatus(id, status, currentUser) {
  const task = await getTaskById(id);
  const role = normalizeRole(currentUser?.role);

  if (task.status === 'DISPUTED' && role !== 'ADMIN') {
    const err = new Error('Task is frozen due to dispute and cannot change status now');
    err.statusCode = 409;
    throw err;
  }

  if (role === 'PROVIDER') {
    if (task.assignedProviderId !== currentUser.id) {
      const err = new Error('You can only update tasks assigned to you');
      err.statusCode = 403;
      throw err;
    }

    if (task.escrowStatus !== 'HELD') {
      const err = new Error('Requester must deposit escrow before provider can change progress status');
      err.statusCode = 400;
      throw err;
    }
    await trackingService.requireValidVerification(task, currentUser.id);

    const allowedProviderStatuses = ['ASSIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION'];
    if (!allowedProviderStatuses.includes(status)) {
      const err = new Error('Providers can only set ASSIGNED, IN_PROGRESS, or PENDING_CONFIRMATION');
      err.statusCode = 400;
      throw err;
    }

    if (status === task.status) return task;
    if (status === 'PENDING_CONFIRMATION') {
      throw Object.assign(new Error('Use a 100% progress update to explicitly mark the task completed'), { statusCode: 409 });
    }
    if (!(task.status === 'ASSIGNED' && status === 'IN_PROGRESS')) {
      throw Object.assign(new Error('Invalid provider status transition'), { statusCode: 409 });
    }
    await schedule.assertNotWorkingElsewhere(currentUser.id, id);
    const updatedTask = await taskRepository.updateTaskStatus(id, status);
    await logActivity(id, currentUser.id, 'STATUS_CHANGED', `Provider changed status to ${status}.`, {
      from: task.status,
      to: status,
    });
    return updatedTask;
  }

  if (isRequesterRole(role)) {
    if (task.createdById !== currentUser.id) {
      const err = new Error('You can only update your own tasks');
      err.statusCode = 403;
      throw err;
    }

    if (status === 'CANCELLED') return cancelTask(id, 'Requester cancelled task', currentUser);
    if (status === 'COMPLETED') return confirmTaskCompletion(id, currentUser);
    if (status === task.status) return task;
    throw Object.assign(new Error('Use the dedicated cancellation or completion endpoint'), { statusCode: 409 });

  }

  if (role === 'ADMIN') {
    throw Object.assign(new Error('Use the dedicated dispute or settlement action'), { statusCode: 409 });
  }

  const err = new Error('Forbidden');
  err.statusCode = 403;
  throw err;
}

async function updateTask(id, payload, currentUser) {
  const task = await getTaskById(id);
  assertRequesterRole(currentUser);
  if (task.createdById !== currentUser.id) {
    const err = new Error('You can only edit your own tasks');
    err.statusCode = 403;
    throw err;
  }

  validateImageUrls(payload.imageUrls);

  const editable = ['title', 'description', 'category', 'budget', 'wardId', 'siteAddress', 'siteLatitude', 'siteLongitude', 'addressDetail', 'dueDate', 'deadline', 'maxBids', 'imageUrls', 'estimatedHours'];
  if (Object.keys(payload).some(key => !editable.includes(key))) throw Object.assign(new Error('Protected task fields cannot be edited'), { statusCode: 400 });
  if (!['OPEN', 'BIDDING'].includes(task.status)) throw Object.assign(new Error('Assigned task terms cannot be edited'), { statusCode: 409 });
  const updatePayload = { ...payload };
  delete updatePayload.wardId;
  const siteKeys = ['wardId', 'siteAddress', 'siteLatitude', 'siteLongitude'];
  const siteChanged = siteKeys.some(key => Object.prototype.hasOwnProperty.call(payload, key));
  if (siteChanged) {
    const ward = resolveWard(payload.wardId ?? task.locationId);
    const nextSite = {
      siteAddress: payload.siteAddress ?? task.siteAddress,
      siteLatitude: payload.siteLatitude ?? task.siteLatitude,
      siteLongitude: payload.siteLongitude ?? task.siteLongitude,
    };
    if (!nextSite.siteAddress || !Number.isFinite(nextSite.siteLatitude) || !Number.isFinite(nextSite.siteLongitude)) {
      throw Object.assign(new Error('Complete task address and coordinates are required'), { statusCode: 400 });
    }
    Object.assign(updatePayload, nextSite, {
      location: ward.location,
      locationId: ward.id,
      siteVersion: Number(task.siteVersion || 1) + 1,
    });
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'dueDate') || Object.prototype.hasOwnProperty.call(payload, 'deadline')) {
    updatePayload.dueDate = parseDueDate(payload.dueDate || payload.deadline);
    // A new deadline restarts the "assign before it passes" reminders.
    updatePayload.assignReminderStage = 0;
  }
  if (Object.prototype.hasOwnProperty.call(updatePayload, 'deadline')) {
    delete updatePayload.deadline;
  }
  if (Object.prototype.hasOwnProperty.call(updatePayload, 'maxBids')) {
    updatePayload.maxBids = parseMaxBids(updatePayload.maxBids);
  }
  if (Object.prototype.hasOwnProperty.call(updatePayload, 'estimatedHours')) {
    updatePayload.estimatedHours = schedule.normalizeHours(updatePayload.estimatedHours);
  }

  const nextCategory = Object.prototype.hasOwnProperty.call(updatePayload, 'category')
    ? updatePayload.category
    : task.category;
  const nextBudget = Object.prototype.hasOwnProperty.call(updatePayload, 'budget')
    ? updatePayload.budget
    : task.budget;

  const risk = await assessTaskRisk({
    category: nextCategory,
    budget: nextBudget,
    title: Object.prototype.hasOwnProperty.call(updatePayload, 'title') ? updatePayload.title : task.title,
    description: Object.prototype.hasOwnProperty.call(updatePayload, 'description')
      ? updatePayload.description
      : task.description,
  }, { userId: task.createdById, excludeTaskId: task.id, location: task.location });
  updatePayload.isSuspicious = risk.isSuspicious;
  updatePayload.suspiciousReason = risk.suspiciousReason;
  updatePayload.riskLevel = risk.riskLevel;

  const updatedTask = await taskRepository.updateTask(id, updatePayload);
  if (siteChanged) await trackingService.revokeTaskVerification(id, 'TASK_SITE_CHANGED');
  await logActivity(id, currentUser.id, 'TASK_UPDATED', 'Requester updated task details.', {
    fields: Object.keys(updatePayload),
    riskLevel: risk.riskLevel,
    isSuspicious: risk.isSuspicious,
  });
  return updatedTask;
}

async function saveTask(userId, taskId) {
  await getTaskById(taskId);
  return taskRepository.saveTaskForUser(userId, taskId);
}

async function unsaveTask(userId, taskId) {
  await getTaskById(taskId);
  const deletedCount = await taskRepository.unsaveTaskForUser(userId, taskId);
  return { deleted: deletedCount > 0 };
}

async function listSavedTasks(userId) {
  const saved = await taskRepository.listSavedTasksForUser(userId);
  return saved.map(item => ({ ...item, task: toPublicTask(item.task) }));
}

async function assignProvider(taskId, bidId, currentUser) {
  const task = await getTaskById(taskId);
  assertRequesterRole(currentUser);

  if (task.createdById !== currentUser.id) {
    const err = new Error('You can only assign providers for your own tasks');
    err.statusCode = 403;
    throw err;
  }

  if (task.status === 'DISPUTED') {
    const err = new Error('Cannot assign provider while dispute is active');
    err.statusCode = 409;
    throw err;
  }

  if (!['OPEN', 'BIDDING'].includes(task.status)) {
    const err = new Error('Provider can only be assigned while task is OPEN or BIDDING');
    err.statusCode = 400;
    throw err;
  }

  const chosenBid = await require('../bids/repository').findBidById(Number(bidId));
  const clashes = chosenBid ? await schedule.conflictsForAssignment(task, chosenBid) : [];
  if (clashes.length) {
    throw Object.assign(
      new Error(`This provider has since taken another job at that time ("${clashes[0].title}"). Choose another bid or ask them for a new time.`),
      { statusCode: 409, code: 'SCHEDULE_CONFLICT', conflicts: clashes }
    );
  }

  const acceptedBid = await taskRepository.assignProviderFromBid(taskId, bidId);

  await notificationRepository.createNotification({
    recipientId: acceptedBid.providerId,
    senderId: currentUser.id,
    taskId,
    message: `Your bid was accepted for task "${task.title}". Waiting for requester escrow deposit.`,
  });

  await notificationRepository.createNotification({
    recipientId: currentUser.id,
    senderId: acceptedBid.providerId,
    taskId,
    message: `Provider assigned for "${task.title}". Please deposit escrow to start work.`,
  });

  await logActivity(taskId, currentUser.id, 'PROVIDER_ASSIGNED', 'Requester selected a provider from bids.', {
    bidId,
    providerId: acceptedBid.providerId,
    escrowStatus: 'PENDING_DEPOSIT',
  });

  return acceptedBid;
}

async function listRequesterTasks(userId, currentUser) {
  triggerAutoAssignExpiredBiddingTasks();
  if (userId !== currentUser.id) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  await expiry.runExpiry(logActivity);
  await runAutoRelease();
  const tasks = await taskRepository.listTasksByRequester(userId);
  return hydrateTaskListWithOverdue(tasks);
}

async function listAssignedTasks(userId, currentUser) {
  triggerAutoAssignExpiredBiddingTasks();
  if (userId !== currentUser.id) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  assertProviderRole(currentUser);
  await runAutoRelease();
  const tasks = await taskRepository.listAssignedTasksForProvider(userId);
  const hydratedTasks = await hydrateTaskListWithOverdue(tasks);
  return hydratedTasks.map((task) => task.escrowStatus === 'HELD' ? task : toPublicTask(task));
}

async function listSuggestedTasksForProvider(currentUser) {
  triggerAutoAssignExpiredBiddingTasks();
  assertProviderRole(currentUser);
  await expiry.runExpiry(logActivity);
  const profile = await taskRepository.getProviderProfileByUserId(currentUser.id);
  const specialties = profile?.specialties || (currentUser?.skills ? [currentUser.skills] : []);
  // Provider's home point (or ward centre) vs each task's site point (or ward centre).
  const providerAt = nearby.providerPoint(await taskRepository.getUserHomeAddress(currentUser.id));

  const tasks = await taskRepository.listTasks({});
  const hydratedTasks = await hydrateTaskListWithOverdue(tasks);
  const candidateTasks = hydratedTasks.filter((task) => {
    if (task.createdById === currentUser.id) return false;
    if (task.assignedProviderId && task.assignedProviderId !== currentUser.id) return false;
    const status = String(task.status || '').toUpperCase();
    return ['OPEN', 'BIDDING', 'ASSIGNED', 'IN_PROGRESS'].includes(status);
  });

  return candidateTasks
    .map((task) => {
      const specialtyScore = scoreSpecialtyMatch(task.category, specialties);
      const km = nearby.distanceKm(providerAt, nearby.taskPoint(task));
      const locationScore = nearby.locationScore(km);
      const statusScore = scoreStatusPriority(task);
      const total = specialtyScore + locationScore + statusScore;
      return {
        ...toPublicTask(task),
        suggestionScore: total,
        // Plain-language reasons, most important first, shown on the suggested card.
        suggestionReasons: buildSuggestionReasons({ task, currentUser, specialtyScore, km }),
        // Rounded to 0.5 km so the exact site stays private until the provider is hired.
        distanceKm: nearby.displayDistanceKm(km),
        sortKm: km,
      };
    })
    .sort((a, b) => {
      if (b.suggestionScore !== a.suggestionScore) {
        return b.suggestionScore - a.suggestionScore;
      }
      // Equal scores: the closer task first, then the usual browse order.
      if (a.sortKm != null && b.sortKm != null && a.sortKm !== b.sortKm) return a.sortKm - b.sortKm;
      return compareTasksForBrowse(a, b);
    })
    .map(({ sortKm: _sortKm, ...task }) => task);
}

async function getTaskProgress(taskId, currentUser) {
  const task = await getTaskById(taskId);
  if (!canAccessTaskProgress(task, currentUser)) {
    const err = new Error('Only assigned provider and task requester can view task progress');
    err.statusCode = 403;
    throw err;
  }

  const [updates, subtasks, disputes, activities, payments] = await Promise.all([
    taskRepository.listProgressUpdatesForTask(taskId),
    taskRepository.listSubtasksForTask(taskId),
    taskRepository.listDisputesForTask(taskId),
    taskRepository.listTaskActivity(taskId, 120),
    taskRepository.listPaymentTransactionsForTask(taskId),
  ]);
  const latestUpdate = updates[0] || null;
  const taskForViewer = normalizeRole(currentUser?.role) === 'PROVIDER' && task.escrowStatus !== 'HELD'
    ? toPublicTask(task)
    : task;

  return {
    task: taskForViewer,
    updates,
    subtasks,
    disputes,
    activities,
    payments,
    paymentSummary: {
      escrowStatus: task.escrowStatus,
      paymentStatus: task.paymentStatus,
      escrowAmount: task.escrowAmount ?? null,
      escrowHeldAt: task.escrowHeldAt,
      escrowReleasedAt: task.escrowReleasedAt,
    },
    summary: {
      progressPercent: computeProgressPercent(task, updates, subtasks),
      completedSubtasks: subtasks.filter((item) => item.status === 'DONE').length,
      totalSubtasks: subtasks.length,
      latestNote: latestUpdate?.note || null,
      milestoneStatus: latestUpdate?.milestoneStatus || null,
      attachmentsCount: updates.reduce((count, item) => count + (item.attachments?.length || 0), 0),
      hasOpenDispute: disputes.some((item) => ['OPEN', 'UNDER_REVIEW'].includes(item.status)),
      isOverdue: Boolean(task.isOverdue),
    },
  };
}

async function updateTaskSubtaskStatus(taskId, subtaskId, payload, currentUser) {
  assertProviderRole(currentUser);
  const task = await getTaskById(taskId);
  if (task.assignedProviderId !== currentUser.id) {
    const err = new Error('Only assigned provider can update subtask progress');
    err.statusCode = 403;
    throw err;
  }
  assertProgressNotLocked(task);
  if (task.escrowStatus !== 'HELD') throw Object.assign(new Error('Requester must fund escrow before progress updates'), { statusCode: 409 });
  await trackingService.requireValidVerification(task, currentUser.id);
  if (!['ASSIGNED', 'IN_PROGRESS'].includes(task.status)) {
    const err = new Error('Subtask updates are only allowed for active assigned tasks');
    err.statusCode = 400;
    throw err;
  }
  if (task.status === 'ASSIGNED') await schedule.assertNotWorkingElsewhere(currentUser.id, taskId);

  const existingSubtask = await taskRepository.getSubtaskById(taskId, subtaskId);
  if (!existingSubtask) {
    const err = new Error('Subtask not found');
    err.statusCode = 404;
    throw err;
  }
  if (existingSubtask.status === 'DONE') {
    if (payload.status === 'DONE') {
      return { task: await getTaskById(taskId), subtasks: await taskRepository.listSubtasksForTask(taskId), alreadyDone: true };
    }
    throw Object.assign(new Error('This subtask is already completed and cannot be reopened'), { statusCode: 409 });
  }

  const result = await taskRepository.updateSubtaskStatus(taskId, subtaskId, payload.status);
  if (!result.count) {
    const err = new Error('Failed to update subtask status');
    err.statusCode = 400;
    throw err;
  }
  if (task.status === 'ASSIGNED') await taskRepository.updateTaskStatus(taskId, 'IN_PROGRESS');

  const subtasks = await taskRepository.listSubtasksForTask(taskId);
  const doneCount = subtasks.filter((item) => item.status === 'DONE').length;
  const nextProgressPercent = subtasks.length > 0 ? Math.round((doneCount / subtasks.length) * 100) : 0;

  await logActivity(taskId, currentUser.id, 'SUBTASK_STATUS_UPDATED', `Provider updated subtask "${existingSubtask.title}" to ${payload.status}.`, {
    subtaskId,
    status: payload.status,
    progressPercent: nextProgressPercent,
  });

  return {
    task: await getTaskById(taskId),
    subtasks,
    summary: {
      progressPercent: nextProgressPercent,
      completedSubtasks: doneCount,
      totalSubtasks: subtasks.length,
    },
  };
}

/**
 * Mark every unfinished subtask whose checkpoint (progressPercent) is at or below
 * the reported progress as DONE, logging each one. Returns the completed subtasks.
 */
async function completeSubtasksCoveredByProgress(taskId, progressPercent, currentUser) {
  const reported = Number(progressPercent);
  if (!Number.isFinite(reported)) return [];
  const subtasks = await taskRepository.listSubtasksForTask(taskId);
  const covered = subtasks.filter((subtask) => subtask.status !== 'DONE'
    && Number.isFinite(Number(subtask.progressPercent))
    && Number(subtask.progressPercent) <= reported);
  for (const subtask of covered) {
    await taskRepository.updateSubtaskStatus(taskId, subtask.id, 'DONE');
    await logActivity(
      taskId,
      currentUser.id,
      'SUBTASK_STATUS_UPDATED',
      `Subtask "${subtask.title}" was completed automatically by the ${reported}% progress update.`,
      { subtaskId: subtask.id, status: 'DONE', previousStatus: subtask.status, automatic: true, progressPercent: reported }
    );
  }
  return covered.map((subtask) => ({ ...subtask, status: 'DONE' }));
}

// Once the provider has published the task as completed, the progress panel is read-only.
function assertProgressNotLocked(task) {
  if (['PENDING_CONFIRMATION', 'COMPLETED', 'AWAITING_PAYMENT'].includes(task.status)) {
    const err = new Error('This task has already been published as completed. Progress can no longer be changed.');
    err.statusCode = 409;
    throw err;
  }
}

async function createTaskProgressUpdate(taskId, payload, currentUser) {
  assertProviderRole(currentUser);
  const task = await getTaskById(taskId);

  if (task.assignedProviderId !== currentUser.id) {
    const err = new Error('Only assigned provider can update this task progress');
    err.statusCode = 403;
    throw err;
  }

  assertProgressNotLocked(task);

  if (task.status === 'DISPUTED') {
    const err = new Error('Task is in dispute. Progress updates are frozen until resolved');
    err.statusCode = 409;
    throw err;
  }

  if (task.escrowStatus !== 'HELD') {
    const err = new Error('Requester must deposit escrow before progress updates can be posted');
    err.statusCode = 400;
    throw err;
  }
  await trackingService.requireValidVerification(task, currentUser.id);

  if (!['ASSIGNED', 'IN_PROGRESS'].includes(task.status)) {
    const err = new Error('Task progress can only be updated for active assigned tasks');
    err.statusCode = 400;
    throw err;
  }
  if (task.status === 'ASSIGNED') await schedule.assertNotWorkingElsewhere(currentUser.id, taskId);

  const markAsCompleted = Boolean(payload.markAsCompleted);
  if (markAsCompleted && payload.progressPercent !== 100) {
    const err = new Error('Progress must be 100% before marking task as completed');
    err.statusCode = 400;
    throw err;
  }
  // Checked last: it uses up the PIN, so a rejected request must not reach it.
  // A PIN handed over on site before the report means the requester already confirmed.
  const pinConfirmed = markAsCompleted ? await require('./pin').consumeIfVerified(task) : false;

  const progressUpdate = await taskRepository.createTaskProgressUpdate({
    taskId,
    providerId: currentUser.id,
    progressPercent: payload.progressPercent,
    note: payload.note,
    attachments: payload.attachments || [],
    milestoneStatus: payload.milestoneStatus || null,
  });

  let nextStatus = task.status;
  if (markAsCompleted) {
    nextStatus = 'PENDING_CONFIRMATION';
  } else if (task.status === 'ASSIGNED') {
    nextStatus = 'IN_PROGRESS';
  }

  if (nextStatus !== task.status) {
    await taskRepository.updateTaskStatus(taskId, nextStatus);
  }

  // A progress update at X% also completes every checkpoint at or below X%.
  const autoCompletedSubtasks = await completeSubtasksCoveredByProgress(taskId, payload.progressPercent, currentUser);

  await logActivity(
    taskId,
    currentUser.id,
    markAsCompleted ? 'PROGRESS_MARKED_COMPLETED' : 'PROGRESS_UPDATED',
    markAsCompleted
      ? 'Provider marked task as completed and requested confirmation.'
      : `Provider posted progress update: ${payload.progressPercent}%`,
    {
      progressPercent: payload.progressPercent,
      milestoneStatus: payload.milestoneStatus || null,
      markAsCompleted,
    }
  );

  if (markAsCompleted) {
    await notificationRepository.createNotification({
      recipientId: task.createdById,
      senderId: currentUser.id,
      taskId,
      message: pinConfirmed
        ? `Provider ${currentUser.name || currentUser.email} completed "${task.title}" with your PIN. Payment is being released.`
        : `Provider ${currentUser.name || currentUser.email} marked "${task.title}" as completed. Give them your completion PIN or confirm in the app. If you do nothing within ${AUTO_RELEASE_HOURS} hours and open no dispute, payment is released automatically.`,
    });
  } else {
    await notificationRepository.createNotification({
      recipientId: task.createdById,
      senderId: currentUser.id,
      taskId,
      message: `Provider ${currentUser.name || currentUser.email} posted a new progress update for "${task.title}".`,
    });
  }

  if (pinConfirmed) {
    const settlement = await finalizeCompletion(taskId, {
      actorId: currentUser.id,
      action: 'COMPLETION_CONFIRMED_BY_PIN',
      message: "Provider reported 100% with the requester's verified completion PIN; completion confirmed.",
    });
    return { ...settlement, task: settlement.task, progressUpdate, autoCompletedSubtasks, completedWithPin: true };
  }

  const updatedTask = await getTaskById(taskId);
  return {
    task: updatedTask,
    progressUpdate,
    autoCompletedSubtasks,
  };
}

async function confirmTaskCompletion(taskId, currentUser) {
  assertRequesterRole(currentUser);
  const task = await getTaskById(taskId);
  if (task.createdById !== currentUser.id) {
    throw Object.assign(new Error('You can only confirm completion for your own tasks'), { statusCode: 403 });
  }
  return finalizeCompletion(taskId, {
    actorId: currentUser.id,
    action: 'COMPLETION_CONFIRMED',
    message: 'Requester confirmed provider completion.',
  });
}

/**
 * Close a task the provider reported done and pay the provider. Confirmation comes
 * from the requester's button, the requester's PIN entered on site, or the
 * 24-hour auto release. Escrow is released on the requester's behalf.
 */
async function finalizeCompletion(taskId, { actorId, action, message }) {
  const confirmationTask = await require('../../database/taskTransaction').withTaskLock(taskId, async () => {
    const task = await getTaskById(taskId);
    if (task.status === 'PAID' && task.escrowStatus === 'RELEASED') return task;
    if (!['PENDING_CONFIRMATION', 'COMPLETED'].includes(task.status)) {
      throw Object.assign(new Error('Task must be pending confirmation before requester confirmation'), { statusCode: 400 });
    }
    if (task.escrowStatus !== 'HELD') {
      throw Object.assign(new Error('Escrow must be held before completion confirmation and payment release'), { statusCode: 400 });
    }
    if (task.status === 'PENDING_CONFIRMATION'
      && !(await require('../payments/repository').hasProviderCompletionConfirmation(taskId, task.assignedProviderId))) {
      throw Object.assign(new Error('Provider must explicitly mark 100% completion before requester confirmation'), { statusCode: 409 });
    }
    if (task.status !== 'COMPLETED') {
      await taskRepository.updateTask(taskId, { status: 'COMPLETED' });
      await logActivity(taskId, actorId, action, message, { previousStatus: task.status });
    }
    return task;
  });
  if (confirmationTask.status === 'PAID' && confirmationTask.escrowStatus === 'RELEASED') {
    return { success: true, task: confirmationTask };
  }

  // Confirmation/audit commits separately so a failed settlement stays retryable.
  let releaseResult;
  try {
    releaseResult = await paymentService.releaseEscrowForTask(taskId, { id: confirmationTask.createdById, role: 'REQUESTER' }, {
      reason: `Auto release after ${action.toLowerCase().split('_').join(' ')}`,
    });
  } catch (_error) {
    return {
      success: true,
      settlementPending: true,
      message: 'Completion confirmed. Escrow remains held; settlement can be retried.',
      task: await getTaskById(taskId),
    };
  }

  return {
    success: true,
    message: 'Completion confirmed and TEST/DEMO settlement recorded; no Stripe Connect transfer was sent.',
    task: releaseResult.task,
    releaseTransaction: releaseResult.transaction,
    settlementMode: releaseResult.settlementMode,
  };
}

/**
 * Pay providers whose requester neither handed over the PIN, confirmed, nor opened
 * a dispute within AUTO_RELEASE_HOURS of the provider reporting the job done.
 */
async function autoReleaseUnconfirmedTasks(now = new Date()) {
  const cutoff = new Date(now.getTime() - AUTO_RELEASE_HOURS * 60 * 60 * 1000);
  const due = await taskRepository.listTasksDueForAutoRelease(cutoff);
  let released = 0;
  for (const task of due) {
    try {
      const result = await finalizeCompletion(task.id, {
        actorId: null,
        action: 'COMPLETION_AUTO_CONFIRMED',
        message: `No PIN, confirmation or dispute from the requester within ${AUTO_RELEASE_HOURS} hours of completion; payment released automatically.`,
      });
      if (!result.settlementPending) released += 1;
    } catch {
      // A dispute or status change in the meantime: leave the task alone.
    }
  }
  return released;
}

// One run at a time; callers await the run already in progress.
let autoReleaseRunning = null;
function runAutoRelease() {
  if (!autoReleaseRunning) {
    autoReleaseRunning = autoReleaseUnconfirmedTasks().catch(() => 0).finally(() => { autoReleaseRunning = null; });
  }
  return autoReleaseRunning;
}

async function getTaskActivity(taskId, currentUser) {
  const task = await getTaskById(taskId);
  if (!canAccessTaskProgress(task, currentUser)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }

  return taskRepository.listTaskActivity(taskId, 120);
}

async function openTaskDispute(taskId, payload, currentUser) {
  const task = await getTaskById(taskId);
  const role = normalizeRole(currentUser.role);
  const isParticipant = task.createdById === currentUser.id || task.assignedProviderId === currentUser.id;

  if (!isParticipant && role !== 'ADMIN') {
    const err = new Error('Only task requester or assigned provider can open disputes');
    err.statusCode = 403;
    throw err;
  }

  if (!['ASSIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'COMPLETED', 'AWAITING_PAYMENT', 'DISPUTED'].includes(task.status)) {
    const err = new Error('Disputes are only available for active assigned tasks');
    err.statusCode = 400;
    throw err;
  }

  const existingDisputes = await taskRepository.listDisputesForTask(taskId);
  const hasOpenDispute = existingDisputes.some((item) => ['OPEN', 'UNDER_REVIEW'].includes(item.status));
  if (hasOpenDispute) {
    const err = new Error('This task already has an active dispute');
    err.statusCode = 409;
    throw err;
  }

  const dispute = await taskRepository.createDispute({
    taskId,
    openedById: currentUser.id,
    reason: payload.reason,
    description: payload.description,
    evidenceUrls: payload.evidenceUrls || [],
    status: 'OPEN',
  });

  const nextTaskData = {
    status: 'DISPUTED',
  };

  if (!['NONE', 'REFUNDED', 'RELEASED'].includes(task.escrowStatus)) {
    nextTaskData.escrowStatus = 'FROZEN';
  }

  if (!['RELEASED', 'REFUNDED'].includes(task.paymentStatus)) {
    nextTaskData.paymentStatus = 'FROZEN';
  }

  const updatedTask = await taskRepository.updateTask(taskId, nextTaskData);
  await trackingService.revokeTaskVerification(taskId, 'TASK_DISPUTED');

  await logActivity(taskId, currentUser.id, 'DISPUTE_OPENED', `Dispute opened: ${payload.reason}.`, {
    disputeId: dispute.id,
    reason: payload.reason,
  });

  await notifyTaskParties(updatedTask, {
    senderId: currentUser.id,
    message: `A dispute was opened for task "${task.title}". Task and payment flow are temporarily frozen.`,
  });

  return {
    dispute,
    task: updatedTask,
  };
}

async function listTaskDisputes(taskId, currentUser) {
  const task = await getTaskById(taskId);
  if (!canAccessTaskProgress(task, currentUser)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }

  return taskRepository.listDisputesForTask(taskId);
}

/** Put a disputed task back where it stopped (complaint rejected or closed without settlement). */
async function resumeDisputedTask(task) {
  const paymentsRepository = require('../payments/repository');
  const progressCount = await taskRepository.countProgressUpdatesForTask(task.id);
  const funded = await paymentsRepository.findLatestSuccessfulEscrowDeposit(task.id);
  const providerFinished = funded && task.assignedProviderId
    && await paymentsRepository.hasProviderCompletionConfirmation(task.id, task.assignedProviderId);
  let status = 'ASSIGNED';
  if (providerFinished) status = 'PENDING_CONFIRMATION';
  else if (funded && progressCount > 0) status = 'IN_PROGRESS';
  return taskRepository.updateTask(task.id, {
    status,
    escrowStatus: task.escrowStatus === 'FROZEN' ? (funded ? 'HELD' : 'PENDING_DEPOSIT') : task.escrowStatus,
    paymentStatus: task.paymentStatus === 'FROZEN' ? (funded ? 'ESCROW_HELD' : 'ESCROW_PENDING') : task.paymentStatus,
  });
}

/** SETTLE: money split by severity, warning for whoever was at fault (see disputeSettlement.js). */
async function settleDispute(task, dispute, payload, currentUser) {
  if (!['OPEN', 'UNDER_REVIEW'].includes(dispute.status)) {
    throw Object.assign(new Error('This dispute is already closed'), { statusCode: 409 });
  }
  if (task.status !== 'DISPUTED') {
    throw Object.assign(new Error('The task is no longer under dispute'), { statusCode: 409 });
  }
  const plan = planDisputeSettlement(task, dispute, payload);
  const resolution = payload.resolution.trim();

  let updatedTask;
  let split = null;
  if (plan.finding === 'INVALID') {
    updatedTask = await resumeDisputedTask(task);
  } else if (['HELD', 'FROZEN'].includes(task.escrowStatus)
    && await require('../payments/repository').findLatestSuccessfulEscrowDeposit(task.id)) {
    const result = await paymentService.settleDisputedEscrow(task.id, currentUser, {
      providerPercent: plan.providerPercent,
      reason: `Dispute #${dispute.id}: ${resolution}`,
    });
    updatedTask = result.task;
    split = result.split;
  } else {
    // Valid complaint but no money was ever held: nothing to split, the job ends here.
    updatedTask = await taskRepository.updateTask(task.id, {
      status: 'CANCELLED',
      escrowStatus: task.escrowStatus === 'FROZEN' ? 'NONE' : task.escrowStatus,
      paymentStatus: task.paymentStatus === 'FROZEN' ? 'UNPAID' : task.paymentStatus,
      canceledAt: new Date(),
      cancellationReason: `Dispute #${dispute.id}: ${resolution}`,
    });
  }

  let warning = null;
  let warningError = null;
  if (plan.warnUserId) {
    try {
      warning = await warnings.changeWarnings(plan.warnUserId, {
        change: 1,
        reason: plan.finding === 'INVALID'
          ? `False dispute on task "${task.title}": ${resolution}`
          : `Dispute upheld against you on task "${task.title}" (${plan.severity.toLowerCase()}): ${resolution}`,
        taskId: task.id,
        createdById: currentUser.id,
      });
    } catch (error) {
      warningError = error.message; // e.g. account already removed; the settlement still stands
    }
  }

  const summary = describePlan(plan);
  const updatedDispute = await taskRepository.updateDispute(dispute.id, {
    status: plan.disputeStatus,
    resolution,
    adminNote: summary,
    resolvedById: currentUser.id,
  });

  await logActivity(task.id, currentUser.id, 'DISPUTE_SETTLED', `Admin settled dispute #${dispute.id}. ${summary}`, {
    disputeId: dispute.id,
    finding: plan.finding,
    severity: plan.severity,
    compensationPercent: plan.compensationPercent,
    providerPercent: plan.providerPercent,
    openerRole: plan.openerRole,
    warnedUserId: warning ? plan.warnUserId : null,
    warnedRole: warning ? plan.warnRole : null,
    warningError,
    split,
  });
  await notifyTaskParties(updatedTask, {
    senderId: currentUser.id,
    message: `Admin decision on the dispute for "${task.title}": ${summary}`,
  });

  return { success: true, dispute: updatedDispute, task: updatedTask, settlement: { ...plan, split, warningIssued: Boolean(warning), warningError } };
}

async function reviewDisputeByAdmin(taskId, disputeId, payload, currentUser) {
  assertAdminRole(currentUser);

  const dispute = await taskRepository.findDisputeById(disputeId);
  if (!dispute || dispute.taskId !== taskId) {
    const err = new Error('Dispute not found for this task');
    err.statusCode = 404;
    throw err;
  }

  let task = await getTaskById(taskId);
  if (payload.action === 'SETTLE') return settleDispute(task, dispute, payload, currentUser);

  const updatedDispute = await taskRepository.updateDispute(disputeId, {
    status: payload.status,
    resolution: payload.resolution || null,
    adminNote: payload.resolution || null,
    resolvedById: currentUser.id,
  });

  if (payload.action === 'REFUND_ESCROW') {
    const refundResult = await paymentService.refundEscrowForTask(taskId, currentUser, {
      reason: payload.resolution || 'Admin dispute resolution refund',
    });
    task = refundResult.task;
  } else if (payload.action === 'RELEASE_ESCROW') {
    // A disputed task is DISPUTED/FROZEN, which the normal release path rejects: settle 100% to the provider.
    const releaseResult = task.status === 'DISPUTED'
      ? await paymentService.settleDisputedEscrow(taskId, currentUser, {
        providerPercent: 100,
        reason: payload.resolution || 'Admin dispute resolution release',
      })
      : await paymentService.releaseEscrowForTask(taskId, currentUser, {
        reason: payload.resolution || 'Admin dispute resolution release',
      });
    task = releaseResult.task;
  } else if (payload.action === 'FORCE_CANCEL') {
    task = await taskRepository.updateTask(taskId, {
      status: 'CANCELLED',
      canceledAt: new Date(),
      cancellationReason: payload.resolution || 'Cancelled by admin decision',
    });
  } else if (task.status === 'DISPUTED' && ['REJECTED', 'CLOSED'].includes(payload.status)) {
    task = await resumeDisputedTask(task);
  }

  await logActivity(taskId, currentUser.id, 'DISPUTE_REVIEWED', `Admin reviewed dispute #${disputeId}.`, {
    status: payload.status,
    action: payload.action || 'NONE',
  });

  await notifyTaskParties(task, {
    senderId: currentUser.id,
    message: `Admin reviewed dispute for task "${task.title}". Result: ${payload.status}.`,
  });

  return {
    success: true,
    dispute: updatedDispute,
    task,
  };
}

async function cancelTask(taskId, reason, currentUser) {
  assertRequesterRole(currentUser);
  const task = await getTaskById(taskId);

  if (task.createdById !== currentUser.id) {
    const err = new Error('You can only cancel your own task');
    err.statusCode = 403;
    throw err;
  }

  if (task.status === 'DISPUTED') {
    const err = new Error('Task is under dispute. Please wait for admin review');
    err.statusCode = 409;
    throw err;
  }

  const progressCount = await taskRepository.countProgressUpdatesForTask(taskId);
  const canCancelDirectly = ['OPEN', 'BIDDING'].includes(task.status)
    || (task.status === 'ASSIGNED' && progressCount === 0);

  if (!canCancelDirectly) {
    const err = new Error('Work has started. Open a dispute instead of direct cancellation');
    err.statusCode = 400;
    throw err;
  }

  let updatedTask;
  if (['HELD', 'FROZEN'].includes(task.escrowStatus)) {
    const refundResult = await paymentService.refundEscrowForTask(taskId, currentUser, {
      reason: reason || 'Requester cancelled task',
    });
    updatedTask = refundResult.task;
  } else {
    updatedTask = await taskRepository.updateTask(taskId, {
      status: 'CANCELLED',
      canceledAt: new Date(),
      cancellationReason: reason,
      paymentStatus: task.paymentStatus === 'ESCROW_PENDING' ? 'UNPAID' : task.paymentStatus,
      escrowStatus: task.escrowStatus === 'PENDING_DEPOSIT' ? 'NONE' : task.escrowStatus,
    });
  }
  await trackingService.revokeTaskVerification(taskId, 'TASK_CANCELLED');

  await logActivity(taskId, currentUser.id, 'TASK_CANCELLED', 'Requester cancelled task.', {
    reason,
  });

  if (task.assignedProviderId) {
    await notificationRepository.createNotification({
      recipientId: task.assignedProviderId,
      senderId: currentUser.id,
      taskId,
      message: `Requester cancelled task "${task.title}".`,
    });
  }

  return {
    success: true,
    task: updatedTask,
  };
}

/**
 * The assigned provider drops the job before work starts. A reason is required.
 * - Only while ASSIGNED with no progress posted; after that, a dispute is the way out.
 * - The requester's deposit (if any) is refunded and the task goes back on the market:
 *   the other bids are reopened (BIDDING) or, with none, the task is OPEN again.
 * - Penalty: none when the reason is on the requester's side. Otherwise one warning
 *   when cancelling within 24 hours of the planned start (or the deadline), or for the
 *   third cancellation in 30 days.
 */
async function providerCancelTask(taskId, payload, currentUser) {
  assertProviderRole(currentUser);
  const reasonInfo = PROVIDER_CANCEL_REASONS[payload.reasonCode];
  if (!reasonInfo) throw Object.assign(new Error('Choose a cancellation reason'), { statusCode: 400 });
  const note = String(payload.note || '').trim();
  if (payload.reasonCode === 'OTHER' && note.length < 10) {
    throw Object.assign(new Error('Please explain the reason in at least 10 characters'), { statusCode: 400 });
  }
  const reasonText = note ? `${reasonInfo.label}: ${note}` : reasonInfo.label;

  return require('../../database/taskTransaction').withTaskLock(taskId, async () => {
    const task = await getTaskById(taskId);
    if (task.assignedProviderId !== currentUser.id) {
      throw Object.assign(new Error('Only the assigned provider can cancel this job'), { statusCode: 403 });
    }
    if (task.status !== 'ASSIGNED' || (await taskRepository.countProgressUpdatesForTask(taskId)) > 0) {
      throw Object.assign(
        new Error('Work has already started. Open a dispute so an admin can settle the payment fairly.'),
        { statusCode: 409, code: 'WORK_STARTED' }
      );
    }

    const now = new Date();
    if (['HELD', 'FROZEN'].includes(task.escrowStatus)) {
      // Refunds are made in the requester's name: the money goes back to them.
      await paymentService.refundEscrowForTask(taskId, { id: task.createdById, role: 'REQUESTER' }, {
        reason: `Provider cancelled: ${reasonText}`,
        keepTaskOpen: true,
      });
    }
    const reopened = await taskRepository.reopenTaskAfterProviderCancel(taskId, currentUser.id, `Provider cancelled: ${reasonText}`);
    if (!reopened) throw Object.assign(new Error('Task changed while cancelling; refresh and try again'), { statusCode: 409 });
    await trackingService.revokeTaskVerification(taskId, 'PROVIDER_CANCELLED');

    // Penalty check: counted before this cancellation is logged.
    const startAt = task.scheduledStartAt || task.dueDate;
    const hoursLeft = startAt ? (new Date(startAt).getTime() - now.getTime()) / 3600000 : Infinity;
    const isLate = hoursLeft < LATE_CANCEL_HOURS;
    const since = new Date(now.getTime() - CANCEL_WINDOW_DAYS * 24 * 3600000);
    const earlierCancels = await taskRepository.countProviderCancellations(currentUser.id, since);
    const tooFrequent = earlierCancels + 1 > CANCEL_FREE_LIMIT;
    const penalised = reasonInfo.providerFault && (isLate || tooFrequent);
    let warning = null;
    if (penalised) {
      warning = await warnings.changeWarnings(currentUser.id, {
        change: 1,
        reason: isLate
          ? `Cancelled "${task.title}" less than ${LATE_CANCEL_HOURS} hours before the start`
          : `Cancelled ${earlierCancels + 1} jobs in ${CANCEL_WINDOW_DAYS} days`,
        taskId,
        now,
      });
    }

    await logActivity(taskId, currentUser.id, 'PROVIDER_CANCELLED', `Provider cancelled the job. Reason: ${reasonText}.`, {
      reasonCode: payload.reasonCode,
      note: note || null,
      refunded: ['HELD', 'FROZEN'].includes(task.escrowStatus),
      late: isLate,
      penalised,
      reopenedAs: reopened.status,
    });
    await notificationRepository.createNotification({
      recipientId: task.createdById,
      senderId: currentUser.id,
      taskId,
      message: `The provider cancelled "${task.title}" (${reasonText}).`
        + (['HELD', 'FROZEN'].includes(task.escrowStatus) ? ' Your deposit has been refunded.' : '')
        + (reopened.status === 'BIDDING' ? ' The other bids are open again: choose a new provider.' : ' The task is open for new bids.'),
    });

    return {
      success: true,
      task: reopened,
      penalised,
      warningCount: warning?.user?.warningCount ?? null,
      message: penalised
        ? 'Job cancelled. You received a warning for cancelling late or too often.'
        : 'Job cancelled without a penalty.',
    };
  });
}

/** The provider's upcoming jobs, in start order, for planning their time. */
async function getProviderSchedule(currentUser) {
  assertProviderRole(currentUser);
  return schedule.getProviderSchedule(currentUser.id);
}

async function listAllDisputesForAdmin(currentUser) {
  assertAdminRole(currentUser);
  return taskRepository.listAllDisputes();
}

/** Deadline reminders and expiry, for the server timer (also runs when lists load). */
function runExpiryJob() {
  return expiry.runExpiry(logActivity);
}

module.exports = {
  runExpiryJob,
  PROVIDER_CANCEL_REASONS,
  providerCancelTask,
  getProviderSchedule,
  getRepostSuggestions,
  repostTask,
  deleteTaskPermanently,
  createTask,
  listTasks,
  getTaskById,
  getPublicTaskById,
  getTaskForViewer,
  updateTaskStatus,
  updateTask,
  saveTask,
  unsaveTask,
  listSavedTasks,
  assignProvider,
  listRequesterTasks,
  listAssignedTasks,
  listSuggestedTasksForProvider,
  getTaskProgress,
  updateTaskSubtaskStatus,
  createTaskProgressUpdate,
  confirmTaskCompletion,
  finalizeCompletion,
  autoReleaseUnconfirmedTasks,
  runAutoRelease,
  AUTO_RELEASE_HOURS,
  getTaskActivity,
  openTaskDispute,
  listTaskDisputes,
  reviewDisputeByAdmin,
  cancelTask,
  listAllDisputesForAdmin,
};

// The same task lock also serializes payment confirmation, refund and GPS writes.
for (const name of ['updateTaskStatus', 'updateTask', 'updateTaskSubtaskStatus', 'createTaskProgressUpdate', 'openTaskDispute', 'reviewDisputeByAdmin', 'cancelTask']) {
  const action = module.exports[name];
  module.exports[name] = (taskId, ...args) => require('../../database/taskTransaction').withTaskLock(taskId, () => action(taskId, ...args));
}
