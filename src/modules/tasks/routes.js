const express = require('express');
const { createValidationMiddleware } = require('../../shared/validation/validateRequest');
const { authenticate, authenticateIfPresent, requireRoles } = require('../../shared/middlewares/auth');
const { createRateLimitMiddleware } = require('../../shared/middlewares/rateLimitMemory');
const {
  createTaskSchema,
  listTasksQuerySchema,
  taskIdParamsSchema,
  saveTaskParamsSchema,
  updateTaskStatusSchema,
  createTaskProgressUpdateSchema,
  updateTaskSubtaskStatusSchema,
  assignProviderSchema,
  createDisputeSchema,
  cancelTaskSchema,
  providerCancelSchema,
  disputeIdParamsSchema,
  adminReviewDisputeSchema,
  updateTaskSchema,
  taskSubtaskParamsSchema,
  repostTaskSchema,
} = require('./validation');
const taskController = require('./controller');

const router = express.Router();
const progressRateLimit = createRateLimitMiddleware({
  windowMs: 60 * 1000,
  max: 8,
  keyPrefix: 'task-progress',
});
const disputeRateLimit = createRateLimitMiddleware({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyPrefix: 'task-dispute',
});
const completionRateLimit = createRateLimitMiddleware({
  windowMs: 60 * 1000,
  max: 6,
  keyPrefix: 'task-completion',
});

const pin = require('./pin');
for (const [method, suffix, action] of [
  ['get', '', (req) => pin.status(Number(req.params.id), req.user)],
  ['post', '', (req) => pin.issue(Number(req.params.id), req.user)],
  ['post', '/verify', (req) => pin.verify(Number(req.params.id), req.body?.pin, req.user)],
]) {
  router[method](`/:id/completion-pin${suffix}`, authenticate, completionRateLimit,
    createValidationMiddleware({ params: taskIdParamsSchema }), async (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      try { res.json(await action(req)); } catch (error) { next(error); }
    });
}

// POST /tasks
router.post(
  '/',
  authenticate,
  requireRoles('REQUESTER', 'CLIENT'),
  createValidationMiddleware({ body: createTaskSchema }),
  taskController.createTask
);

// GET /tasks
router.get(
  '/',
  authenticateIfPresent,
  createValidationMiddleware({ query: listTasksQuerySchema }),
  taskController.listTasks
);

// GET /tasks/saved/me
router.get(
  '/saved/me',
  authenticate,
  taskController.listSavedTasks
);

// GET /tasks/requester/me
router.get(
  '/requester/me',
  authenticate,
  requireRoles('REQUESTER', 'CLIENT'),
  taskController.listRequesterTasks
);

// GET /tasks/provider/assigned/me
router.get(
  '/provider/assigned/me',
  authenticate,
  requireRoles('PROVIDER'),
  taskController.listProviderAssignedTasks
);

// GET /tasks/provider/schedule/me: the provider's upcoming jobs, for planning their time
router.get(
  '/provider/schedule/me',
  authenticate,
  requireRoles('PROVIDER'),
  async (req, res, next) => {
    try { res.json(await require('./service').getProviderSchedule(req.user)); } catch (error) { next(error); }
  }
);

// GET /tasks/suggested/me
router.get(
  '/suggested/me',
  authenticate,
  requireRoles('PROVIDER'),
  taskController.listSuggestedTasksForProvider
);

// GET /tasks/disputes/all (admin)
router.get(
  '/disputes/all',
  authenticate,
  requireRoles('ADMIN'),
  taskController.listAllDisputesForAdmin
);

// GET /tasks/:id/progress
router.get(
  '/:id/progress',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.getTaskProgress
);

// POST /tasks/:id/progress
router.post(
  '/:id/progress',
  authenticate,
  progressRateLimit,
  createValidationMiddleware({
    params: taskIdParamsSchema,
    body: createTaskProgressUpdateSchema,
  }),
  taskController.createTaskProgressUpdate
);

// PATCH /tasks/:id/subtasks/:subtaskId
router.patch(
  '/:id/subtasks/:subtaskId',
  authenticate,
  createValidationMiddleware({
    params: taskSubtaskParamsSchema,
    body: updateTaskSubtaskStatusSchema,
  }),
  taskController.updateTaskSubtaskStatus
);

// Expired tasks (requester only): tips, edit + repost, permanent delete
router.get(
  '/:id/repost-suggestions',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.getRepostSuggestions
);
router.patch(
  '/:id/repost',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema, body: repostTaskSchema }),
  taskController.repostTask
);
router.delete(
  '/:id/permanent',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.deleteTaskPermanently
);

// POST /tasks/:id/confirm-completion
router.post(
  '/:id/confirm-completion',
  authenticate,
  completionRateLimit,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.confirmTaskCompletion
);

// GET /tasks/:id/activity
router.get(
  '/:id/activity',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.getTaskActivity
);

// GET /tasks/:id/disputes
router.get(
  '/:id/disputes',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.listTaskDisputes
);

// POST /tasks/:id/disputes
router.post(
  '/:id/disputes',
  authenticate,
  disputeRateLimit,
  createValidationMiddleware({
    params: taskIdParamsSchema,
    body: createDisputeSchema,
  }),
  taskController.openTaskDispute
);

// PATCH /tasks/:id/disputes/:disputeId/review
router.patch(
  '/:id/disputes/:disputeId/review',
  authenticate,
  requireRoles('ADMIN'),
  createValidationMiddleware({
    params: disputeIdParamsSchema,
    body: adminReviewDisputeSchema,
  }),
  taskController.reviewDisputeByAdmin
);

// POST /tasks/:id/cancel
router.post(
  '/:id/cancel',
  authenticate,
  completionRateLimit,
  createValidationMiddleware({
    params: taskIdParamsSchema,
    body: cancelTaskSchema,
  }),
  taskController.cancelTask
);

// POST /tasks/:id/provider-cancel: the assigned provider drops the job, with a reason
router.post(
  '/:id/provider-cancel',
  authenticate,
  requireRoles('PROVIDER'),
  completionRateLimit,
  createValidationMiddleware({ params: taskIdParamsSchema, body: providerCancelSchema }),
  async (req, res, next) => {
    try { res.json(await require('./service').providerCancelTask(Number(req.params.id), req.body, req.user)); } catch (error) { next(error); }
  }
);

// GET /tasks/:id
router.get(
  '/:id',
  authenticateIfPresent,
  createValidationMiddleware({ params: taskIdParamsSchema }),
  taskController.getTaskById
);

// PATCH /tasks/:id/status
router.patch(
  '/:id/status',
  authenticate,
  createValidationMiddleware({
    params: taskIdParamsSchema,
    body: updateTaskStatusSchema,
  }),
  taskController.updateTaskStatus
);

// PATCH /tasks/:id
router.patch(
  '/:id',
  authenticate,
  createValidationMiddleware({ params: taskIdParamsSchema, body: updateTaskSchema }),
  taskController.updateTask
);

// PATCH /tasks/:id/assign-provider
router.patch(
  '/:id/assign-provider',
  authenticate,
  requireRoles('REQUESTER', 'CLIENT'),
  createValidationMiddleware({ params: taskIdParamsSchema, body: assignProviderSchema }),
  taskController.assignProvider
);

// POST /tasks/:id/save
router.post(
  '/:id/save',
  authenticate,
  createValidationMiddleware({ params: saveTaskParamsSchema }),
  taskController.saveTask
);

// DELETE /tasks/:id/save
router.delete(
  '/:id/save',
  authenticate,
  createValidationMiddleware({ params: saveTaskParamsSchema }),
  taskController.unsaveTask
);

module.exports = router;
