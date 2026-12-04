// In-app chat between a task's requester and its assigned provider (client feedback
// 2026-12-04: people do not want to hand out their phone number).
//  - Only the two parties can read and write; an admin can read (for disputes).
//  - The chat opens when a provider is assigned. A provider who cancels loses access.
//  - Phone numbers typed into a message are masked; a phone number is shown to the
//    other side only after its owner presses "Share my phone" for this task.
const messagesRepository = require('./repository');
const notificationRepository = require('../notifications/repository');

const WRITABLE_STATUSES = new Set([
  'ASSIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED', 'COMPLETED', 'AWAITING_PAYMENT', 'PAID',
]);
const PHONE_MASK = '[phone hidden: use Share my phone]';
// Vietnamese phone numbers: 0 or +84 / 84 followed by 9 digits, spaces, dots or dashes allowed
// between digits ("0912 345 678", "+84.912.345.678"). Prices and dates do not match.
const PHONE_PATTERN = /(?<!\d)(?:\+?84|0)(?:[\s.\-]?\d){9}(?!\d)/g;

const fail = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

function normalizeRole(role) {
  return String(role || '').toUpperCase();
}

/** Replaces phone numbers in a message with a hint to use the share button. */
function maskPhoneNumbers(text) {
  return String(text).replace(PHONE_PATTERN, PHONE_MASK);
}

async function loadAccess(taskId, user) {
  const task = await messagesRepository.getTaskParticipants(taskId);
  if (!task) throw fail('Task not found', 404);
  const isRequester = task.createdById === user?.id;
  const isProvider = task.assignedProviderId != null && task.assignedProviderId === user?.id;
  const isAdmin = normalizeRole(user?.role) === 'ADMIN';
  if (!isRequester && !isProvider && !isAdmin) {
    throw fail('Only the requester and the assigned provider can use this chat', 403);
  }
  const otherId = isRequester ? task.assignedProviderId : isProvider ? task.createdById : null;
  const canSend = (isRequester || isProvider) && Boolean(task.assignedProviderId) && WRITABLE_STATUSES.has(task.status);
  return { task, isRequester, isProvider, isAdmin, otherId, canSend };
}

function publicPerson(person) {
  return person ? { id: person.id, name: person.name, profilePhotoUrl: person.profilePhotoUrl || null } : null;
}

/** Messages of the task; opening them marks the other side's messages as read. */
async function listMessages(taskId, user) {
  const access = await loadAccess(taskId, user);
  if (access.isRequester || access.isProvider) await messagesRepository.markRead(taskId, user.id);
  const messages = await messagesRepository.listMessages(taskId);
  return {
    taskId,
    canSend: access.canSend,
    closedReason: access.canSend ? null
      : !access.task.assignedProviderId ? 'The chat opens once a provider is assigned.'
        : access.isAdmin ? 'Admins can read this chat but not write in it.'
          : 'This task is closed, so the chat is read-only.',
    participants: {
      requester: publicPerson(access.task.createdBy),
      provider: publicPerson(access.task.assignedProvider),
    },
    messages: messages.map((message) => ({ ...message, mine: message.senderId === user.id })),
  };
}

async function sendMessage(taskId, body, user) {
  const access = await loadAccess(taskId, user);
  if (!access.canSend) throw fail('You cannot send messages on this task right now', 409, 'CHAT_CLOSED');
  const text = maskPhoneNumbers(String(body || '').trim());
  if (!text) throw fail('Message cannot be empty', 400);

  // Notify only on the first unread message, so a burst of messages is one notification.
  const alreadyUnread = await messagesRepository.countUnreadFrom(taskId, user.id);
  const message = await messagesRepository.createMessage({ taskId, senderId: user.id, body: text.slice(0, 1000) });
  if (!alreadyUnread && access.otherId) {
    try {
      await notificationRepository.createNotification({
        recipientId: access.otherId,
        senderId: user.id,
        taskId,
        message: `New message about "${access.task.title}" from ${user.name || 'the other party'}.`,
      });
    } catch {
      // Notifications are best effort.
    }
  }
  return { ...message, mine: true, masked: text !== String(body || '').trim() };
}

/**
 * Phone numbers by consent: each side sees the other's number only after the
 * other pressed "Share my phone" on this task.
 */
async function getContact(taskId, user) {
  const access = await loadAccess(taskId, user);
  const shares = new Set((await messagesRepository.listContactShares(taskId)).map((share) => share.userId));
  const describe = (person) => person && {
    ...publicPerson(person),
    sharedPhone: shares.has(person.id),
    phone: shares.has(person.id) || access.isAdmin ? person.phone || null : null,
  };
  const requester = describe(access.task.createdBy);
  const provider = access.task.assignedProviderId ? describe(access.task.assignedProvider) : null;
  const me = access.isRequester ? requester : access.isProvider ? provider : null;
  const other = access.isRequester ? provider : access.isProvider ? requester : null;
  return {
    taskId,
    me: me && { id: me.id, sharedPhone: me.sharedPhone, hasPhone: Boolean((access.isRequester ? access.task.createdBy : access.task.assignedProvider)?.phone) },
    other,
    ...(access.isAdmin ? { requester, provider } : {}),
  };
}

async function setPhoneShared(taskId, shared, user) {
  const access = await loadAccess(taskId, user);
  if (!access.isRequester && !access.isProvider) throw fail('Only the two parties can share a phone number', 403);
  if (!access.task.assignedProviderId) throw fail('You can share your phone once a provider is assigned', 409);
  if (shared) {
    const own = access.isRequester ? access.task.createdBy : access.task.assignedProvider;
    if (!own?.phone) throw fail('Add a phone number to your profile first', 400, 'NO_PHONE');
    await messagesRepository.shareContact(taskId, user.id);
    if (access.otherId) {
      try {
        await notificationRepository.createNotification({
          recipientId: access.otherId,
          senderId: user.id,
          taskId,
          message: `${user.name || 'The other party'} shared their phone number for "${access.task.title}".`,
        });
      } catch {
        // best effort
      }
    }
  } else {
    await messagesRepository.unshareContact(taskId, user.id);
  }
  return getContact(taskId, user);
}

module.exports = { listMessages, sendMessage, getContact, setPhoneShared, maskPhoneNumbers };
