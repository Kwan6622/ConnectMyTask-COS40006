// Time planning for providers (client feedback, 2026-12-04):
//  - every task has an expected length (requester's estimate, else a category default);
//  - a provider bids with a planned start time, and the bid is refused when it would
//    overlap a job they already hold (including travel time between the two sites);
//  - a provider works on one job at a time: they cannot start or check in to a second
//    task while another one is IN_PROGRESS.
const taskRepository = require('./repository');
const { distanceKm, taskPoint } = require('./nearby');

/** Typical job length in hours, used when the requester gives no estimate. */
const CATEGORY_DEFAULT_HOURS = Object.freeze({
  DELIVERY: 1.5,
  HOME_REPAIR: 2,
  CLEANING: 3,
  IT_SUPPORT: 2,
  TECH_SUPPORT: 2,
  PERSONAL_ASSISTANT: 2,
  MOVING: 4,
  TUTORING: 2,
  OTHER: 2,
});
const MIN_HOURS = 0.5;
const MAX_HOURS = 72;
/** City travel speed used to estimate the gap needed between two jobs. */
const TRAVEL_KMH = 20;
const MIN_TRAVEL_MINUTES = 15;
const MAX_TRAVEL_MINUTES = 120;
/** Used when one of the two sites has no coordinates. */
const DEFAULT_TRAVEL_MINUTES = 30;
/** A planned start may be a little in the past (clock skew, slow form). */
const START_GRACE_MS = 5 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const fail = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

function defaultHours(category) {
  return CATEGORY_DEFAULT_HOURS[String(category || '').toUpperCase()] ?? CATEGORY_DEFAULT_HOURS.OTHER;
}

/** Hours rounded to the nearest quarter, or null when not given. Throws on nonsense. */
function normalizeHours(value) {
  if (value === undefined || value === null || value === '') return null;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < MIN_HOURS || hours > MAX_HOURS) {
    throw fail(`Estimated time must be between ${MIN_HOURS} and ${MAX_HOURS} hours`, 400);
  }
  return Math.round(hours * 4) / 4;
}

/** The task's expected length: its own estimate, else the category default. */
function taskHours(task) {
  const own = Number(task?.estimatedHours);
  return Number.isFinite(own) && own > 0 ? own : defaultHours(task?.category);
}

/** Minutes needed to get from one task site to the other. */
function travelMinutes(a, b) {
  const km = distanceKm(taskPoint(a), taskPoint(b));
  if (km == null) return DEFAULT_TRAVEL_MINUTES;
  return Math.min(MAX_TRAVEL_MINUTES, Math.max(MIN_TRAVEL_MINUTES, Math.round((km / TRAVEL_KMH) * 60)));
}

/** { start, end } in ms for a task with a planned start, else null. */
function slotOf(task, startOverride, hoursOverride) {
  const startValue = startOverride ?? task?.scheduledStartAt;
  if (!startValue) return null;
  const start = new Date(startValue).getTime();
  if (Number.isNaN(start)) return null;
  const hours = hoursOverride ?? taskHours(task);
  return { start, end: start + hours * HOUR_MS };
}

/**
 * Jobs the provider already holds that clash with the candidate slot. Two jobs clash
 * when they overlap once the travel time between the two sites is added as a gap.
 */
function findConflicts(candidate, committedTasks) {
  const slot = slotOf(candidate, candidate.scheduledStartAt, candidate.estimatedHours);
  if (!slot) return [];
  const conflicts = [];
  for (const other of committedTasks) {
    if (Number(other.id) === Number(candidate.id)) continue;
    const otherSlot = slotOf(other);
    if (!otherSlot) continue;
    const gap = travelMinutes(candidate, other) * 60 * 1000;
    if (slot.start < otherSlot.end + gap && otherSlot.start < slot.end + gap) {
      conflicts.push({
        taskId: other.id,
        title: other.title,
        status: other.status,
        startsAt: new Date(otherSlot.start).toISOString(),
        endsAt: new Date(otherSlot.end).toISOString(),
        travelMinutes: gap / 60000,
      });
    }
  }
  return conflicts;
}

function describeConflict(conflict) {
  const time = (iso) => new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit',
  });
  return `"${conflict.title}" (${time(conflict.startsAt)} to ${time(conflict.endsAt)}, plus about ${conflict.travelMinutes} min travel)`;
}

/**
 * Check a bid's planned start and length against the task deadline and the provider's
 * other jobs. Returns the normalized { proposedStartAt, estimatedHours } to store.
 */
async function checkBidSchedule(task, payload, providerId, now = new Date()) {
  const estimatedHours = normalizeHours(payload.estimatedHours);
  if (!payload.proposedStartAt) return { proposedStartAt: null, estimatedHours };

  const start = new Date(payload.proposedStartAt);
  if (Number.isNaN(start.getTime())) throw fail('Planned start time is not a valid date', 400);
  if (start.getTime() < now.getTime() - START_GRACE_MS) throw fail('Planned start time must be in the future', 400);
  const hours = estimatedHours ?? taskHours(task);
  if (task.dueDate && start.getTime() + hours * HOUR_MS > new Date(task.dueDate).getTime()) {
    throw fail(`Planned start plus ${hours} hour(s) of work ends after the task deadline. Start earlier or ask the requester for more time.`, 400, 'SCHEDULE_AFTER_DEADLINE');
  }

  const committed = await taskRepository.listProviderCommittedTasks(providerId);
  const conflicts = findConflicts({ ...task, scheduledStartAt: start, estimatedHours: hours }, committed);
  if (conflicts.length) {
    throw Object.assign(
      fail(`This time clashes with a job you already have: ${conflicts.map(describeConflict).join('; ')}. Pick another start time.`, 409, 'SCHEDULE_CONFLICT'),
      { conflicts }
    );
  }
  return { proposedStartAt: start, estimatedHours };
}

/**
 * Re-check at assignment time: the provider may have taken another overlapping job
 * since bidding. Returns the conflicts (empty when free).
 */
async function conflictsForAssignment(task, bid) {
  if (!bid?.proposedStartAt) return [];
  const committed = await taskRepository.listProviderCommittedTasks(bid.providerId);
  return findConflicts({
    ...task,
    scheduledStartAt: bid.proposedStartAt,
    estimatedHours: bid.estimatedHours ?? taskHours(task),
  }, committed);
}

/** Fields copied onto the task when a bid is accepted. */
function scheduleFromBid(task, bid) {
  return {
    scheduledStartAt: bid?.proposedStartAt || null,
    estimatedHours: bid?.estimatedHours ?? task?.estimatedHours ?? null,
  };
}

/**
 * One job at a time: refuse to start or check in to `taskId` while the provider has
 * another task IN_PROGRESS. Reporting that task done (PENDING_CONFIRMATION) frees them.
 */
async function assertNotWorkingElsewhere(providerId, taskId) {
  const busy = await taskRepository.findOtherTaskInProgress(providerId, taskId);
  if (busy) {
    throw fail(
      `You are still working on "${busy.title}". Report it done (or cancel it) before starting another job.`,
      409,
      'ANOTHER_TASK_IN_PROGRESS'
    );
  }
}

/** The provider's upcoming jobs in start order, with the free gap before each. */
async function getProviderSchedule(providerId) {
  const committed = await taskRepository.listProviderCommittedTasks(providerId);
  const items = committed.map((task) => {
    const slot = slotOf(task);
    return {
      taskId: task.id,
      title: task.title,
      status: task.status,
      category: task.category,
      location: task.location,
      dueDate: task.dueDate,
      estimatedHours: taskHours(task),
      startsAt: slot ? new Date(slot.start).toISOString() : null,
      endsAt: slot ? new Date(slot.end).toISOString() : null,
    };
  });
  const planned = items.filter((item) => item.startsAt).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const unplanned = items.filter((item) => !item.startsAt);
  for (let i = 1; i < planned.length; i += 1) {
    const prevTask = committed.find((t) => t.id === planned[i - 1].taskId);
    const task = committed.find((t) => t.id === planned[i].taskId);
    const freeMinutes = Math.round((new Date(planned[i].startsAt) - new Date(planned[i - 1].endsAt)) / 60000);
    const travel = travelMinutes(prevTask, task);
    planned[i].gapBeforeMinutes = freeMinutes;
    planned[i].travelMinutes = travel;
    planned[i].tightSchedule = freeMinutes < travel;
  }
  const totalHours = items.reduce((sum, item) => sum + item.estimatedHours, 0);
  return { items: [...planned, ...unplanned], totalHours };
}

module.exports = {
  CATEGORY_DEFAULT_HOURS,
  defaultHours,
  normalizeHours,
  taskHours,
  travelMinutes,
  findConflicts,
  checkBidSchedule,
  conflictsForAssignment,
  scheduleFromBid,
  assertNotWorkingElsewhere,
  getProviderSchedule,
};
