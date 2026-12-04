// Task chat and phone sharing, mounted under /api/tasks.
const express = require('express');
const { z } = require('zod');
const { createValidationMiddleware } = require('../../shared/validation/validateRequest');
const { authenticate } = require('../../shared/middlewares/auth');
const { createRateLimitMiddleware } = require('../../shared/middlewares/rateLimitMemory');
const messagesService = require('./service');

const router = express.Router();
const params = z.object({ id: z.string().regex(/^\d+$/) });
const sendMessageSchema = z.object({ body: z.string().trim().min(1).max(1000) });
const shareSchema = z.object({ shared: z.boolean() });
const sendRateLimit = createRateLimitMiddleware({ windowMs: 60 * 1000, max: 30, keyPrefix: 'task-chat' });

const handle = (action) => async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await action(req)); } catch (error) { next(error); }
};

// GET /tasks/:id/messages
router.get('/:id/messages', authenticate, createValidationMiddleware({ params }),
  handle((req) => messagesService.listMessages(Number(req.params.id), req.user)));

// POST /tasks/:id/messages
router.post('/:id/messages', authenticate, sendRateLimit, createValidationMiddleware({ params, body: sendMessageSchema }),
  handle((req) => messagesService.sendMessage(Number(req.params.id), req.body.body, req.user)));

// GET /tasks/:id/contact: the other side's phone, only if they shared it
router.get('/:id/contact', authenticate, createValidationMiddleware({ params }),
  handle((req) => messagesService.getContact(Number(req.params.id), req.user)));

// PUT /tasks/:id/contact { shared }: show or hide my phone for this task
router.put('/:id/contact', authenticate, createValidationMiddleware({ params, body: shareSchema }),
  handle((req) => messagesService.setPhoneShared(Number(req.params.id), req.body.shared, req.user)));

module.exports = router;
